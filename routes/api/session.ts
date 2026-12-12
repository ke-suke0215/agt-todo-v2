import { defineHandler } from 'void';
import { getApplication } from '../../server/application';

export const GET = defineHandler(async (c) => {
  c.header('Cache-Control', 'no-store');
  const app = await getApplication();
  const viewer = await app.viewer(c.req.raw);
  return c.json({
    googleReady: app.googleReady,
    viewer: viewer && { name: viewer.name, email: viewer.email, local: viewer.local },
  });
});
