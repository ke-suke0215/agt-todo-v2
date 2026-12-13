import OpenAI from 'openai';
import { defineHandler } from 'void';
import { env } from 'void/env';
import { listConversations, readConversationTitle } from '../../../../server/conversations';
import { getViewer } from '../../../../server/viewer';

export const GET = defineHandler(async (c) => {
  c.header('Cache-Control', 'no-store');
  const viewer = await getViewer(c.req.raw);
  if (!viewer) return c.json({ error: 'ログインしてください。' }, 401);
  const conversations = await listConversations(viewer.id);
  const apiKey = env.OPENAI_API_KEY?.trim();
  const untitled = conversations.filter((conversation) => conversation.title === null);
  if (apiKey && untitled.length) {
    const client = new OpenAI({ apiKey, logLevel: 'off' });
    const signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(5000)]);
    for (let offset = 0; offset < untitled.length && !signal.aborted; offset += 6) {
      await Promise.all(untitled.slice(offset, offset + 6).map(async (conversation) => {
        conversation.title = await readConversationTitle(client, conversation.id, viewer.id, signal).catch(() => null);
      }));
    }
  }
  return c.json({ conversations });
});
