import { EventSourceParserStream } from 'eventsource-parser/stream';
import { z } from 'zod';
import {
  chatEvent, chatItem, conversationSchema, deleteApproval, ticketSchema, viewerSchema,
  type ChatEvent, type ChatInput, type CreateTicketInput, type DeleteDecision,
} from './contracts';

async function requireOk(response: Response) {
  if (response.ok) return response;
  const body = z.object({ error: z.string() }).safeParse(await response.json().catch(() => null));
  throw new Error(body.success ? body.data.error : 'サーバーに接続できませんでした。');
}

export async function getSession(signal?: AbortSignal) {
  const response = await fetch('/api/session', { signal }).then(requireOk);
  return z.object({ googleReady: z.boolean(), chatReady: z.boolean(), viewer: viewerSchema.nullable() })
    .parse(await response.json());
}

export async function getTickets(signal?: AbortSignal) {
  const response = await fetch('/api/tickets', { signal }).then(requireOk);
  return z.object({ tickets: ticketSchema.array() }).parse(await response.json()).tickets;
}

export async function createTicket(input: CreateTicketInput) {
  const response = await fetch('/api/tickets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  }).then(requireOk);
  return z.object({ ticket: ticketSchema }).parse(await response.json()).ticket;
}

export async function getConversations(signal: AbortSignal) {
  const response = await fetch('/api/chat/conversations', { signal }).then(requireOk);
  return z.object({ conversations: conversationSchema.array() }).parse(await response.json()).conversations;
}

export async function getConversationMessages(id: string, signal: AbortSignal) {
  const response = await fetch(`/api/chat/conversations/${encodeURIComponent(id)}`, { signal }).then(requireOk);
  return z.object({ messages: chatItem.array() }).parse(await response.json()).messages;
}

export async function submitDeleteDecision(conversationId: string, approvalId: string, decision: DeleteDecision) {
  const response = await fetch(`/api/chat/conversations/${encodeURIComponent(conversationId)}/delete-approvals/${encodeURIComponent(approvalId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(decision),
  }).then(requireOk);
  return deleteApproval.parse(await response.json());
}

export async function streamChat(
  input: ChatInput,
  signal: AbortSignal,
  receive: (event: ChatEvent) => void,
) {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    signal,
  }).then(requireOk);

  if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
    throw new Error('チャットの応答を受信できませんでした。');
  }

  const events = response.body.pipeThrough(new TextDecoderStream()).pipeThrough(new EventSourceParserStream());
  for await (const event of events) {
    const data = chatEvent.parse(JSON.parse(event.data));
    if (data.type === 'error') throw new Error(data.message);
    receive(data);
    if (data.type === 'done') return;
  }
  throw new Error('チャットの接続が切れました。');
}
