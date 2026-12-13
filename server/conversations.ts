import { conversations } from '@schema';
import type OpenAI from 'openai';
import { and, db, desc, eq, sql } from 'void/db';
import { toolName, type ChatItem } from '../src/contracts';
import { inspectDeletion } from './delete-approvals';
import { readToolArgs, readToolResult } from './tool-output';

const columns = { id: conversations.id, updatedAt: conversations.updatedAt, title: conversations.title };
const segmenter = new Intl.Segmenter('ja', { granularity: 'grapheme' });

function ownedBy(id: string, userId: string) {
  return and(eq(conversations.id, id), eq(conversations.userId, userId));
}

export function listConversations(userId: string) {
  return db.select(columns).from(conversations)
    .where(eq(conversations.userId, userId))
    .orderBy(desc(conversations.updatedAt), desc(conversations.id));
}

export function getConversation(id: string, userId: string) {
  return db.select(columns).from(conversations).where(ownedBy(id, userId)).get();
}

function conversationTitle(message: string) {
  const firstLine = message.trim().split(/\r\n|\n|\r/u, 1)[0].trim();
  const cutoff = Array.from(segmenter.segment(firstLine))[40];
  return cutoff ? `${firstLine.slice(0, cutoff.index)}…` : firstLine;
}

export async function createConversation(client: OpenAI, userId: string, message: string, signal: AbortSignal) {
  const { id } = await client.conversations.create({}, { signal });
  await db.insert(conversations).values({ id, userId, title: conversationTitle(message), updatedAt: new Date().toISOString() });
  return id;
}

export async function touchConversation(id: string, userId: string) {
  await db.update(conversations)
    .set({ updatedAt: sql`max(${conversations.updatedAt}, ${new Date().toISOString()})` })
    .where(ownedBy(id, userId));
}

export async function readConversationTitle(client: OpenAI, id: string, userId: string, signal: AbortSignal) {
  const { data } = await client.conversations.items.list(id, { order: 'asc', limit: 10 }, { signal, maxRetries: 0 });
  for (const item of data) {
    if (item.type !== 'message' || item.role !== 'user') continue;
    const title = conversationTitle(messageText(item.content));
    if (!title) continue;
    await db.update(conversations).set({ title }).where(ownedBy(id, userId));
    return title;
  }
  return null;
}

function messageText(content: Array<{ type: string; text?: string; refusal?: string }>) {
  return content.map((part) => part.text ?? part.refusal ?? '').filter(Boolean).join('\n');
}

export async function readConversation(client: OpenAI, id: string, userId: string, signal: AbortSignal) {
  const messages: ChatItem[] = [];
  const tools = new Map<string, Extract<ChatItem, { kind: 'tool' }>>();
  for await (const item of client.conversations.items.list(id, { order: 'asc', limit: 100 }, { signal })) {
    if (item.type === 'message' && (item.role === 'user' || item.role === 'assistant')) {
      const text = messageText(item.content);
      if (text) messages.push({ id: item.id, kind: item.role, text });
    } else if (item.type === 'reasoning') {
      const text = item.summary.map((part) => part.text).join('\n');
      if (text) messages.push({ id: item.id, kind: 'reasoning', text });
    } else if (item.type === 'function_call') {
      const name = toolName.safeParse(item.name);
      if (!name.success) continue;
      const tool = { kind: 'tool', id: item.call_id, name: name.data, args: readToolArgs(item.arguments) } as const;
      messages.push(tool);
      tools.set(item.call_id, tool);
    } else if (item.type === 'function_call_output' && item.call_id) {
      const tool = tools.get(item.call_id);
      if (!tool) continue;
      const result = readToolResult(item.output);
      tool.result = result;
      if (result.ok && 'approvalId' in result) tool.approval = await inspectDeletion(userId, id, result.approvalId);
    }
  }
  return messages;
}
