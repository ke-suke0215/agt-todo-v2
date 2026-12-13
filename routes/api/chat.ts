import OpenAI from 'openai';
import { defineHandler } from 'void';
import { env } from 'void/env';
import { eventStream } from 'void/sse';
import { startChatTrace, type ChatTrace } from '../../server/agent-tracing';
import { findTicketByRequest } from '../../server/database';
import { runAssistant } from '../../server/assistant';
import { abandonChatRun, attachChatRun, claimChatRun, finishChatRun } from '../../server/chat-runs';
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
  const { requestId, message, conversationId, effort = 'low' } = parsed.data;
  if (conversationId !== undefined &&
      (!conversationIdSchema.safeParse(conversationId).success || !await getConversation(conversationId, userId))) {
    return c.json({ error: '会話が見つかりません。' }, 404);
  }

  const apiKey = env.OPENAI_API_KEY?.trim();
  const existing = await findTicketByRequest(userId, requestId);
  if (!apiKey && !existing) return c.json({ error: 'サーバーに OPENAI_API_KEY を設定してください。' }, 503);
  const run = await claimChatRun(userId, requestId, conversationId);
  if (run.state === 'busy') {
    return c.json({ error: 'この会話は応答中です。完了してからもう一度お試しください。' }, 409);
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
      const signal = AbortSignal.timeout(180_000);
      let saved = Boolean(existing);
      let id = conversationId;
      let completed = false;
      let trace: ChatTrace | undefined;
      try {
        if (run.state === 'replay') {
          if (run.conversationId) await send({ type: 'conversation', id: run.conversationId });
          else if (existing) await send({ type: 'ticket', ticket: existing });
          await send({ type: 'replay' });
        } else if (existing) {
          if (id) await send({ type: 'conversation', id });
          await send({ type: 'ticket', ticket: existing });
          await send({ type: 'text', id: requestId, delta: 'この送信で作成したチケットを表示しました。' });
        } else if (apiKey) {
          const client = new OpenAI({ apiKey, logLevel: 'off', maxRetries: 1 });
          if (id) await touchConversation(id, userId);
          else {
            const created = await createConversation(client, userId, message, signal);
            await attachChatRun(userId, requestId, created);
            id = created;
          }
          await send({ type: 'conversation', id });
          try {
            trace = startChatTrace(model, effort, {
              publicKey: env.LANGFUSE_PUBLIC_KEY,
              secretKey: env.LANGFUSE_SECRET_KEY,
              baseUrl: env.LANGFUSE_BASE_URL,
            });
            await runAssistant({
              message, client, conversationId: id, userId, requestId, model, effort, signal, trace,
              send(event) {
                if (event.type === 'ticket') saved = true;
                return send(event);
              },
            });
          } finally {
            await touchConversation(id, userId).catch(() => console.error('Conversation timestamp update failed'));
          }
        }
        completed = true;
      } catch (error) {
        console.error('Chat request failed', error instanceof OpenAI.APIError
          ? { status: error.status, code: error.code }
          : { type: error instanceof Error ? error.name : 'unknown' });
        const message = saved
          ? 'チケットは保存済みですが、チャットの返答が途中で終了しました。'
          : !id
            ? '会話を作成できませんでした。履歴を確認するか、もう一度お試しください。'
            : 'チャットの応答を完了できませんでした。履歴を確認するか、もう一度お試しください。';
        await send({ type: 'error', message });
      } finally {
        if (trace) execution.waitUntil(trace.flush(completed));
        if (run.state === 'started') {
          const release = id || existing ? finishChatRun : abandonChatRun;
          await release(userId, requestId).catch(() => console.error('Chat run release failed'));
        }
      }
      if (completed) await send({ type: 'done' });
    }
  }, { signal: request.signal, headers: { 'Cache-Control': 'no-store, no-transform' } });
});
