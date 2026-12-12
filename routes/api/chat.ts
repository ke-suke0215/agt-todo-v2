import { streamSSE } from 'hono/streaming';
import OpenAI from 'openai';
import { defineHandler } from 'void';
import { getApplication } from '../../server/application';
import { runAssistant } from '../../server/assistant';
import { chatInput, type ChatEvent } from '../../src/contracts';

export const POST = defineHandler(async (c) => {
  const request = c.req.raw;
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) {
    return c.json({ error: 'このページからは送信できません。' }, 403);
  }
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    return c.json({ error: '送信形式が無効です。' }, 415);
  }

  const app = await getApplication();
  const viewer = await app.viewer(request);
  if (!viewer) return c.json({ error: 'ログインしてください。' }, 401);
  const parsed = chatInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'メッセージを確認してください。' }, 400);
  const { requestId, message } = parsed.data;

  const existing = app.tickets.findByRequest(viewer.id, requestId);
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!existing && !apiKey) {
    return c.json({ error: '.env に OPENAI_API_KEY を設定してください。' }, 503);
  }

  c.header('Cache-Control', 'no-store');
  return streamSSE(c, async (stream) => {
    const abort = new AbortController();
    stream.onAbort(() => abort.abort());
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(60_000)]);
    let ticket = existing;
    async function send(event: ChatEvent) {
      if (!stream.aborted && !stream.closed) {
        await stream.writeSSE({ data: JSON.stringify(event) });
      }
    }

    try {
      if (existing) {
        await send({ type: 'ticket', ticket: existing });
        await send({ type: 'text', delta: 'この送信で作成したチケットを表示しました。' });
      } else if (apiKey) {
        await runAssistant(message, apiKey, signal, (input) => {
          signal.throwIfAborted();
          ticket ??= app.tickets.create(viewer.id, requestId, input);
          return ticket;
        }, send);
      }
      await send({ type: 'done' });
    } catch (error) {
      if (stream.aborted) return;
      console.error('Chat request failed', error instanceof OpenAI.APIError
        ? { status: error.status, code: error.code }
        : { type: error instanceof Error ? error.name : 'unknown' });
      const message = ticket
        ? 'チケットは保存済みですが、チャットの返答が途中で終了しました。'
        : error instanceof OpenAI.APIError && error.status === 401
          ? 'OpenAI が API キーを認証できませんでした。'
          : error instanceof OpenAI.APIError && error.status === 429
            ? 'OpenAI API の利用上限に達しました。時間をおいて再試行してください。'
            : 'チャットの応答を完了できませんでした。';
      await send({ type: 'error', message });
    }
  });
});
