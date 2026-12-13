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
  title: z.string().nullable(),
});

export type Conversation = z.infer<typeof conversationSchema>;

export const reasoningEfforts = ['none', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export const reasoningEffort = z.enum(reasoningEfforts);
export type ReasoningEffort = z.infer<typeof reasoningEffort>;
export const chatMessageLimit = 10000;
export const ticketDetailsLimit = 5000;

export const chatInput = z.object({
  requestId: z.uuid(),
  message: z.string().trim().min(1).max(chatMessageLimit),
  conversationId: z.string().optional(),
  effort: reasoningEffort.optional(),
});

export type ChatInput = z.infer<typeof chatInput>;

export const ticketInput = z.object({
  title: z.string().trim().min(1).max(200),
  details: z.string().trim().max(ticketDetailsLimit).nullable(),
});

export const createTicketInput = ticketInput.extend({
  requestId: z.uuid(),
  status: ticketStatus,
});

export type CreateTicketInput = z.infer<typeof createTicketInput>;

export const ticketPatch = ticketInput.extend({ status: ticketStatus }).partial()
  .refine((fields) => Object.values(fields).some((value) => value !== undefined));
export type TicketPatch = z.infer<typeof ticketPatch>;
export const ticketSummary = ticketSchema.pick({ id: true, title: true, status: true });

export const toolLabels = {
  create_todo: 'チケットを追加',
  search_todos: 'チケットを検索',
  search_todos_by_meaning: '意味でチケットを検索',
  get_todo: 'チケットの詳細を取得',
  update_todo: 'チケットを更新',
  delete_todo: 'チケットの削除を確認',
} as const;
export const toolName = z.enum(Object.keys(toolLabels) as (keyof typeof toolLabels)[]);

export const toolResult = z.union([
  z.object({ ok: z.literal(true), ticket: ticketSchema, approvalId: z.uuid() }),
  z.object({ ok: z.literal(true), ticket: ticketSchema }),
  z.object({ ok: z.literal(true), matches: z.array(ticketSummary), total: z.number().int().nonnegative(), mode: z.enum(['keyword', 'meaning']) }),
  z.object({ ok: z.literal(false), message: z.string() }),
]);
export type ToolResult = z.infer<typeof toolResult>;

export const deleteApproval = z.discriminatedUnion('state', [
  z.object({ state: z.enum(['pending', 'changed']), id: z.uuid(), revision: z.number().int().nonnegative(), ticket: ticketSchema }),
  z.object({ state: z.enum(['deleted', 'cancelled', 'missing', 'expired']) }),
]);
export type DeleteApproval = z.infer<typeof deleteApproval>;
export const deleteDecision = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('approve'), revision: z.number().int().nonnegative() }),
  z.object({ decision: z.literal('cancel') }),
]);
export type DeleteDecision = z.infer<typeof deleteDecision>;

const toolCall = z.object({ id: z.string(), name: toolName, args: z.json() });
export const chatItem = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['user', 'assistant', 'reasoning']), id: z.string(), text: z.string() }),
  toolCall.extend({ kind: z.literal('tool'), result: toolResult.optional(), approval: deleteApproval.optional() }),
]);
export type ChatItem = z.infer<typeof chatItem>;

export const chatEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('conversation'), id: conversationIdSchema }),
  z.object({ type: z.enum(['text', 'reasoning']), id: z.string(), delta: z.string() }),
  z.object({ type: z.literal('ticket'), ticket: ticketSchema }),
  toolCall.extend({ type: z.literal('tool_start') }),
  z.object({ type: z.literal('tool_result'), id: z.string(), result: toolResult, approval: deleteApproval.optional() }),
  z.object({ type: z.literal('replay') }),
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
