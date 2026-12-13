import { chatRuns } from '@schema';
import { and, db, eq, lte } from 'void/db';

const leaseMs = 210_000;

function byRequest(userId: string, requestId: string) {
  return and(eq(chatRuns.userId, userId), eq(chatRuns.requestId, requestId));
}

export async function claimChatRun(userId: string, requestId: string, conversationId?: string) {
  const now = Date.now();
  await db.update(chatRuns).set({ activeUntil: null }).where(lte(chatRuns.activeUntil, now));
  const [claimed] = await db.insert(chatRuns).values({
    userId, requestId, conversationId, activeUntil: now + leaseMs,
  }).onConflictDoNothing().returning({ requestId: chatRuns.requestId });
  if (claimed) return { state: 'started' } as const;

  const prior = await db.select().from(chatRuns).where(byRequest(userId, requestId)).get();
  if (prior && prior.activeUntil === null) {
    return { state: 'replay', conversationId: prior.conversationId } as const;
  }
  return { state: 'busy' } as const;
}

export async function attachChatRun(userId: string, requestId: string, conversationId: string) {
  await db.update(chatRuns).set({ conversationId }).where(byRequest(userId, requestId));
}

export async function finishChatRun(userId: string, requestId: string) {
  await db.update(chatRuns).set({ activeUntil: null }).where(byRequest(userId, requestId));
}

export async function abandonChatRun(userId: string, requestId: string) {
  await db.delete(chatRuns).where(byRequest(userId, requestId));
}
