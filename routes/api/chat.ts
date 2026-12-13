import OpenAI from 'openai';
import { defineHandler } from 'void';
import { env } from 'void/env';
import { eventStream } from 'void/sse';
import { createTicket, findTicketByRequest } from '../../server/database';
import { runAssistant } from '../../server/assistant';
import { createConversation, getConversation, touchConversation } from '../../server/conversations';
import { getViewer } from '../../server/viewer';
import { chatInput, conversationIdSchema, type ChatEvent } from '../../src/contracts';

export const POST = defineHandler(async (c) => {
  const request = c.req.raw;
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) {
    return c.json({ error: 'このページからは送信できません。' }, 403);
  }
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    return c.json({ error: '送信形式が無効です。' }, 415);
  }

  const viewer = await getViewer(request);
  if (!viewer) return c.json({ error: 'ログインしてください。' }, 401);
  const { id: userId } = viewer;
  const parsed = chatInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'メッセージを確認してください。' }, 400);
  const { requestId, message, conversationId } = parsed.data;
  if (conversationId !== undefined &&
      (!conversationIdSchema.safeParse(conversationId).success || !await getConversation(conversationId, userId))) {
    return c.json({ error: '会話が見つかりません。' }, 404);
  }

  const existing = await findTicketByRequest(userId, requestId);
  const apiKey = env.OPENAI_API_KEY?.trim();
  if (!existing && !apiKey) {
    return c.json({ error: 'サーバーに OPENAI_API_KEY を設定してください。' }, 503);
  }

  const model = env.OPENAI_MODEL;
  const execution = c.executionCtx;
  return eventStream((stream) => {
    const task = respond();
    execution.waitUntil(task);
    return task;

    async function send(event: ChatEvent) {
      if (stream.signal.aborted) return;
      try {
        await stream.send({ data: event });
      } catch (error) {
        if (!stream.signal.aborted) throw error;
      }
    }

    async function respond() {
      // Let OpenAI finish saving the turn if the browser disconnects from the SSE response.
      const signal = AbortSignal.timeout(60_000);
      let ticket = existing;
      let id = conversationId;
      try {
        if (existing) {
          if (id) await send({ type: 'conversation', id });
          await send({ type: 'ticket', ticket: existing });
          await send({ type: 'text', delta: 'この送信で作成したチケットを表示しました。' });
        } else if (apiKey) {
          const client = new OpenAI({ apiKey, logLevel: 'off', maxRetries: 1 });
          if (id) await touchConversation(id, userId);
          else id = await createConversation(client, userId, signal);
          await send({ type: 'conversation', id });
          try {
            await runAssistant(message, client, id, model, signal, async (input) => {
              signal.throwIfAborted();
              ticket ??= await createTicket(userId, requestId, input);
              return ticket;
            }, send);
          } finally {
            await touchConversation(id, userId).catch(() => console.error('Conversation timestamp update failed'));
          }
        }
        await send({ type: 'done' });
      } catch (error) {
        console.error('Chat request failed', error instanceof OpenAI.APIError
          ? { status: error.status, code: error.code }
          : { type: error instanceof Error ? error.name : 'unknown' });
        const message = ticket
          ? 'チケットは保存済みですが、チャットの返答が途中で終了しました。'
          : !id
            ? '会話を作成できませんでした。履歴を確認するか、もう一度お試しください。'
            : 'チャットの応答を完了できませんでした。履歴を確認するか、もう一度お試しください。';
        await send({ type: 'error', message });
      }
    }
  }, { signal: request.signal, headers: { 'Cache-Control': 'no-store, no-transform' } });
});
