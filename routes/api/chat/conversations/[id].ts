import OpenAI from 'openai';
import { defineHandler } from 'void';
import { env } from 'void/env';
import { getConversation, readConversation } from '../../../../server/conversations';
import { getViewer } from '../../../../server/viewer';
import { conversationIdSchema } from '../../../../src/contracts';

export const GET = defineHandler(async (c) => {
  c.header('Cache-Control', 'no-store');
  const viewer = await getViewer(c.req.raw);
  if (!viewer) return c.json({ error: 'ログインしてください。' }, 401);
  const id = conversationIdSchema.safeParse(c.req.param('id'));
  if (!id.success || !await getConversation(id.data, viewer.id)) {
    return c.json({ error: '会話が見つかりません。' }, 404);
  }
  const apiKey = env.OPENAI_API_KEY?.trim();
  if (!apiKey) return c.json({ error: 'サーバーに OPENAI_API_KEY を設定してください。' }, 503);

  try {
    const client = new OpenAI({ apiKey, logLevel: 'off', maxRetries: 1 });
    const signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(20_000)]);
    return c.json({ messages: await readConversation(client, id.data, viewer.id, signal) });
  } catch {
    return c.json({ error: '会話を読み込めませんでした。もう一度お試しください。' }, 502);
  }
});
