import { defineHandler } from 'void';
import { env } from 'void/env';
import { getViewer, googleReady } from '../../server/viewer';

export const GET = defineHandler(async (c) => {
  c.header('Cache-Control', 'no-store');
  const viewer = await getViewer(c.req.raw);
  return c.json({
    googleReady: googleReady(),
    chatReady: Boolean(env.OPENAI_API_KEY?.trim()),
    viewer: viewer && { name: viewer.name, email: viewer.email, local: viewer.local },
  });
});
