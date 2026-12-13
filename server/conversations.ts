import { conversations } from '@schema';
import type OpenAI from 'openai';
import { and, db, desc, eq, sql } from 'void/db';
import type { ChatMessage } from '../src/contracts';

const columns = { id: conversations.id, updatedAt: conversations.updatedAt };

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

export async function createConversation(client: OpenAI, userId: string, signal: AbortSignal) {
  const { id } = await client.conversations.create({}, { signal });
  await db.insert(conversations).values({ id, userId, updatedAt: new Date().toISOString() });
  return id;
}

export async function touchConversation(id: string, userId: string) {
  await db.update(conversations)
    .set({ updatedAt: sql`max(${conversations.updatedAt}, ${new Date().toISOString()})` })
    .where(ownedBy(id, userId));
}

export async function readConversation(client: OpenAI, id: string, signal: AbortSignal) {
  const messages: ChatMessage[] = [];
  for await (const item of client.conversations.items.list(id, { order: 'asc', limit: 100 }, { signal })) {
    if (item.type !== 'message' || (item.role !== 'user' && item.role !== 'assistant')) continue;
    const text = item.content.flatMap((part) => {
      if (part.type === 'input_text' || part.type === 'output_text') return [part.text];
      if (part.type === 'refusal') return [part.refusal];
      return [];
    }).join('\n');
    if (text) messages.push({ id: item.id, role: item.role, text });
  }
  return messages;
}
