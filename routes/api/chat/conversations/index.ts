import { defineHandler } from 'void';
import { listConversations } from '../../../../server/conversations';
import { getViewer } from '../../../../server/viewer';

export const GET = defineHandler(async (c) => {
  c.header('Cache-Control', 'no-store');
  const viewer = await getViewer(c.req.raw);
  if (!viewer) return c.json({ error: 'ログインしてください。' }, 401);
  return c.json({ conversations: await listConversations(viewer.id) });
});
