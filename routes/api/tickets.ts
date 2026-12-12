import { defineHandler } from 'void';
import { getApplication } from '../../server/application';
import { createTicketInput } from '../../src/contracts';

export const GET = defineHandler(async (c) => {
  c.header('Cache-Control', 'no-store');
  const app = await getApplication();
  const viewer = await app.viewer(c.req.raw);
  if (!viewer) return c.json({ error: 'ログインしてください。' }, 401);
  return c.json({ tickets: app.tickets.list(viewer.id) });
});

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
  const parsed = createTicketInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'タイトル・説明・ステータスを確認してください。' }, 400);

  const { requestId, status, ...input } = parsed.data;
  c.header('Cache-Control', 'no-store');
  return c.json({ ticket: app.tickets.create(viewer.id, requestId, input, status) });
});
