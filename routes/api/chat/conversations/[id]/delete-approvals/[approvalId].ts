import { defineHandler } from 'void';
import { z } from 'zod';
import { conversationIdSchema, deleteDecision } from '../../../../../../src/contracts';
import { getConversation } from '../../../../../../server/conversations';
import { decideDeletion } from '../../../../../../server/delete-approvals';
import { getViewer } from '../../../../../../server/viewer';

export const POST = defineHandler(async (c) => {
  c.header('Cache-Control', 'no-store');
  const request = c.req.raw;
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return c.json({ error: 'このページからは送信できません。' }, 403);
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    return c.json({ error: '送信形式が無効です。' }, 415);
  }
  const viewer = await getViewer(request);
  if (!viewer) return c.json({ error: 'ログインしてください。' }, 401);
  const id = conversationIdSchema.safeParse(c.req.param('id'));
  const approvalId = z.uuid().safeParse(c.req.param('approvalId'));
  if (!id.success || !approvalId.success || !await getConversation(id.data, viewer.id)) {
    return c.json({ error: '会話または削除確認が見つかりません。' }, 404);
  }
  const decision = deleteDecision.safeParse(await request.json().catch(() => null));
  if (!decision.success) return c.json({ error: '削除の確認内容を確認してください。' }, 400);
  return c.json(await decideDeletion(viewer.id, id.data, approvalId.data, decision.data));
});
