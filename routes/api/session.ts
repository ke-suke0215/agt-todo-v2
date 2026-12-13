import { defineHandler } from 'void';
import { getViewer, googleReady } from '../../server/viewer';

export const GET = defineHandler(async (c) => {
  c.header('Cache-Control', 'no-store');
  const viewer = await getViewer(c.req.raw);
  return c.json({
    googleReady: googleReady(),
    viewer: viewer && { name: viewer.name, email: viewer.email, local: viewer.local },
  });
});
