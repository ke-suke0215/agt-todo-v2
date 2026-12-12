import { defineHandler } from 'void';
import { getApplication } from '../../../server/application';

const handler = defineHandler(async (c) => {
  const { auth, googleReady } = await getApplication();
  if (!googleReady) return c.json({ error: 'Google ログインが未設定です。' }, 503);
  return auth.handler(c.req.raw);
});

export const GET = handler;
export const POST = handler;
