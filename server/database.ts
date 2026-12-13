import { tickets } from '@schema';
import { and, db, desc, eq, inArray, sql } from 'void/db';
import type { z } from 'zod';
import { ticketSchema, ticketSummary, type Ticket, type TicketPatch, type ticketInput } from '../src/contracts';

const ticketColumns = {
  id: tickets.id,
  title: tickets.title,
  details: tickets.details,
  status: tickets.status,
  createdAt: tickets.createdAt,
};

export function ownedTicket(userId: string, id: string) {
  return and(eq(tickets.createdByUserId, userId), eq(tickets.id, id));
}

export async function listTickets(userId: string, statuses?: Ticket['status'][] | null, limit?: number) {
  const query = db.select(ticketColumns).from(tickets)
    .where(and(eq(tickets.createdByUserId, userId), statuses?.length ? inArray(tickets.status, statuses) : undefined))
    .orderBy(desc(tickets.createdAt), desc(tickets.id));
  const rows = await (limit === undefined ? query : query.limit(limit));
  return ticketSchema.array().parse(rows);
}

export async function readTicket(userId: string, id: string) {
  return db.select({ ...ticketColumns, revision: tickets.revision }).from(tickets)
    .where(ownedTicket(userId, id)).get();
}

export async function updateTicket(userId: string, id: string, fields: TicketPatch, revision: number) {
  const [updated] = await db.update(tickets).set({ ...fields, revision: sql`${tickets.revision} + 1` })
    .where(and(ownedTicket(userId, id), eq(tickets.revision, revision))).returning(ticketColumns);
  return updated;
}

export async function searchTickets(userId: string, keywords: string[], statuses: Ticket['status'][] | null) {
  const candidates = await listTickets(userId, statuses);
  const terms = keywords.map((term) => term.trim().toLowerCase()).filter(Boolean);
  const matches = candidates.filter(({ title, details }) => !terms.length ||
    terms.some((term) => title.toLowerCase().includes(term) || details?.toLowerCase().includes(term)));
  return { matches: matches.slice(0, 20).map((ticket) => ticketSummary.parse(ticket)), total: matches.length };
}

export async function findTicketByRequest(userId: string, requestId: string, sourceIndex = 0) {
  const row = await db.select(ticketColumns).from(tickets).where(and(
    eq(tickets.createdByUserId, userId),
    eq(tickets.requestId, requestId),
    eq(tickets.sourceIndex, sourceIndex),
  )).get();
  return row ? ticketSchema.parse(row) : null;
}

export async function createTicket(
  userId: string,
  requestId: string,
  input: z.infer<typeof ticketInput>,
  status: Ticket['status'] = 'todo',
  sourceIndex = 0,
) {
  const [created] = await db.insert(tickets).values({
    id: crypto.randomUUID(), createdByUserId: userId, requestId, sourceIndex,
    title: input.title, details: input.details || null, status,
    createdAt: new Date().toISOString(),
  }).onConflictDoNothing({ target: [tickets.createdByUserId, tickets.requestId, tickets.sourceIndex] }).returning(ticketColumns);
  const ticket = created ?? await findTicketByRequest(userId, requestId, sourceIndex);
  return ticketSchema.parse(ticket);
}
