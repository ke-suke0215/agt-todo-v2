import { tickets } from '@schema';
import { and, db, desc, eq } from 'void/db';
import type { z } from 'zod';
import { ticketSchema, type Ticket, type ticketInput } from '../src/contracts';

const columns = {
  id: tickets.id,
  title: tickets.title,
  details: tickets.details,
  status: tickets.status,
  createdAt: tickets.createdAt,
};

export async function listTickets(userId: string) {
  const rows = await db.select(columns).from(tickets)
    .where(eq(tickets.createdByUserId, userId))
    .orderBy(desc(tickets.createdAt), desc(tickets.id));
  return ticketSchema.array().parse(rows);
}

export async function findTicketByRequest(userId: string, requestId: string) {
  const row = await db.select(columns).from(tickets).where(and(
    eq(tickets.createdByUserId, userId),
    eq(tickets.requestId, requestId),
  )).get();
  return row ? ticketSchema.parse(row) : null;
}

export async function createTicket(
  userId: string,
  requestId: string,
  input: z.infer<typeof ticketInput>,
  status: Ticket['status'] = 'todo',
) {
  const [created] = await db.insert(tickets).values({
    id: crypto.randomUUID(), createdByUserId: userId, requestId,
    title: input.title, details: input.details || null, status,
    createdAt: new Date().toISOString(),
  }).onConflictDoNothing({ target: [tickets.createdByUserId, tickets.requestId] }).returning(columns);
  const ticket = created ?? await findTicketByRequest(userId, requestId);
  return ticketSchema.parse(ticket);
}
