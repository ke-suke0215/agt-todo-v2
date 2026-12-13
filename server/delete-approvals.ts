import { deleteApprovals, tickets } from '@schema';
import { and, db, eq, exists, gt, sql } from 'void/db';
import { ticketSchema, type DeleteApproval, type DeleteDecision } from '../src/contracts';
import { ownedTicket, readTicket } from './database';

const approvalLifetime = 30 * 60 * 1000;

function forConversation(conversationId: string, id: string) {
  return and(eq(deleteApprovals.conversationId, conversationId), eq(deleteApprovals.id, id));
}

export async function requestDeletion(conversationId: string, ticket: { id: string; revision: number }) {
  const id = crypto.randomUUID();
  await db.insert(deleteApprovals).values({
    id, conversationId, ticketId: ticket.id, originalRevision: ticket.revision,
    shownRevision: ticket.revision, expiresAt: Date.now() + approvalLifetime, state: 'pending',
  });
  return id;
}

export async function inspectDeletion(userId: string, conversationId: string, id: string): Promise<DeleteApproval> {
  const filter = forConversation(conversationId, id);
  const approval = await db.select().from(deleteApprovals).where(filter).get();
  if (!approval || approval.expiresAt <= Date.now()) return { state: 'expired' };
  if (approval.state !== 'pending') return { state: approval.state };
  const ticket = await readTicket(userId, approval.ticketId);
  if (!ticket) return { state: 'missing' };
  if (ticket.revision > approval.shownRevision) {
    await db.update(deleteApprovals)
      .set({ shownRevision: sql`max(${deleteApprovals.shownRevision}, ${ticket.revision})` })
      .where(and(filter, eq(deleteApprovals.state, 'pending')));
  }
  return {
    state: ticket.revision === approval.originalRevision ? 'pending' : 'changed',
    id, revision: ticket.revision, ticket: ticketSchema.parse(ticket),
  };
}

export async function decideDeletion(
  userId: string, conversationId: string, id: string, decision: DeleteDecision,
): Promise<DeleteApproval> {
  const filter = forConversation(conversationId, id);
  const approval = await db.select().from(deleteApprovals).where(filter).get();
  const now = Date.now();
  if (!approval || approval.expiresAt <= now) return { state: 'expired' };
  if (approval.state !== 'pending') return { state: approval.state };

  const pending = and(filter, eq(deleteApprovals.state, 'pending'), gt(deleteApprovals.expiresAt, now));
  if (decision.decision === 'cancel') {
    await db.update(deleteApprovals).set({ state: 'cancelled' }).where(pending);
  } else {
    const target = and(ownedTicket(userId, approval.ticketId), eq(tickets.revision, decision.revision));
    await db.batch([
      db.update(deleteApprovals).set({ state: 'deleted' }).where(and(
        pending,
        eq(deleteApprovals.shownRevision, decision.revision),
        exists(db.select({ id: tickets.id }).from(tickets).where(target)),
      )),
      db.delete(tickets).where(and(target, exists(
        db.select({ id: deleteApprovals.id }).from(deleteApprovals).where(
          and(filter, eq(deleteApprovals.state, 'deleted'), eq(deleteApprovals.shownRevision, decision.revision)),
        ),
      ))),
    ]);
  }
  return inspectDeletion(userId, conversationId, id);
}
