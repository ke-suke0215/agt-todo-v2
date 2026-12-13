import { z } from 'zod';

export const ticketStatuses = [
  ['backlog', 'Backlog'],
  ['todo', 'Todo'],
  ['in_progress', 'In Progress'],
  ['in_review', 'In Review'],
  ['done', 'Done'],
  ['canceled', 'Canceled'],
] as const;

export const ticketStatus = z.enum(ticketStatuses.map(([status]) => status));

export const ticketSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  details: z.string().nullable(),
  status: ticketStatus,
  createdAt: z.iso.datetime(),
});

export type Ticket = z.infer<typeof ticketSchema>;

export const conversationIdSchema = z.string().max(128).regex(/^conv_[a-zA-Z0-9_-]+$/);

export const conversationSchema = z.object({
  id: conversationIdSchema,
  updatedAt: z.iso.datetime(),
});

export const chatMessageSchema = z.object({
  id: z.string(),
  role: z.enum(['user', 'assistant']),
  text: z.string(),
});

export type Conversation = z.infer<typeof conversationSchema>;
export type ChatMessage = z.infer<typeof chatMessageSchema>;

export const chatInput = z.object({
  requestId: z.uuid(),
  message: z.string().trim().min(1).max(2000),
  conversationId: z.string().optional(),
});

export type ChatInput = z.infer<typeof chatInput>;

export const ticketInput = z.object({
  title: z.string().trim().min(1).max(200),
  details: z.string().trim().max(2000).nullable(),
});

export const createTicketInput = ticketInput.extend({
  requestId: z.uuid(),
  status: ticketStatus,
});

export type CreateTicketInput = z.infer<typeof createTicketInput>;

export const chatEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('conversation'), id: conversationIdSchema }),
  z.object({ type: z.literal('text'), delta: z.string() }),
  z.object({ type: z.literal('ticket'), ticket: ticketSchema }),
  z.object({ type: z.literal('error'), message: z.string() }),
  z.object({ type: z.literal('done') }),
]);

export type ChatEvent = z.infer<typeof chatEvent>;

export const viewerSchema = z.object({
  name: z.string(),
  email: z.string(),
  local: z.boolean(),
});

export type Viewer = z.infer<typeof viewerSchema>;
