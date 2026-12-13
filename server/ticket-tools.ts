import { tool } from '@openai/agents';
import type OpenAI from 'openai';
import { z } from 'zod';
import { chatMessageLimit, ticketDetailsLimit, ticketInput, ticketPatch, ticketSchema, ticketStatus, type Ticket, type ToolResult } from '../src/contracts';
import type { ChatTrace } from './agent-tracing';
import { createTicket, readTicket, searchTickets, updateTicket } from './database';
import { requestDeletion } from './delete-approvals';
import { searchByMeaning } from './meaning-search';

const missing: ToolResult = { ok: false, message: 'チケットが見つかりません。' };
const statuses = z.array(ticketStatus).nullable();

export function ticketTools(
  client: OpenAI, userId: string, conversationId: string, requestId: string,
  signal: AbortSignal, onSaved: (ticket: Ticket) => Promise<void>,
  trace?: ChatTrace,
) {
  let created = 0;
  return [
    tool({
      name: 'create_todo',
      description: '明確なタイトルのチケットを1件保存する。未指定の詳細とステータスはnull。',
      parameters: z.object({ title: z.string(), details: z.string().nullable(), status: ticketStatus.nullable() }),
      async execute({ title, details, status }): Promise<ToolResult> {
        const input = ticketInput.safeParse({ title, details });
        if (!input.success) return { ok: false, message: 'チケットの入力値が無効です。' };
        signal.throwIfAborted();
        const ticket = await createTicket(userId, requestId, input.data, status ?? 'todo', created++);
        await onSaved(ticket);
        return { ok: true, ticket };
      },
    }),
    tool({
      name: 'search_todos',
      description: 'タイトルと詳細をキーワードで部分一致検索する。配列ならいずれかに一致。ステータスでの絞り込みが可能。指定しない項目はnull。最大20件と全一致件数を返す。',
      parameters: z.object({ keyword: z.union([z.string(), z.array(z.string())]).nullable(), statuses }),
      async execute({ keyword, statuses }): Promise<ToolResult> {
        const keywords = typeof keyword === 'string' ? [keyword] : keyword ?? [];
        if (keywords.length > 20 || keywords.some((word) => word.length > ticketDetailsLimit)) {
          return { ok: false, message: 'キーワードを短くして指定してください。' };
        }
        return { ok: true, mode: 'keyword', ...await searchTickets(userId, keywords, statuses) };
      },
    }),
    tool({
      name: 'search_todos_by_meaning',
      description: 'テーマや活動を表す条件で、チケットのタイトルと詳細の冒頭を意味で検索する。読み取り専用で、関連順に最大20件と全一致件数を返す。',
      parameters: z.object({ query: z.string(), statuses }),
      async execute({ query, statuses }, _context, details): Promise<ToolResult> {
        const topic = query.trim();
        if (!topic || topic.length > chatMessageLimit) return { ok: false, message: '意味で探す条件を確認してください。' };
        return searchByMeaning(client, userId, topic, statuses, signal, trace?.startDecision, details?.toolCall?.callId);
      },
    }),
    tool({
      name: 'get_todo',
      description: 'IDが分かっているチケットを1件取得し、現在の詳細を返す。',
      parameters: z.object({ id: z.string() }),
      async execute({ id }): Promise<ToolResult> {
        const ticket = await readTicket(userId, id);
        return ticket ? { ok: true, ticket: ticketSchema.parse(ticket) } : missing;
      },
    }),
    tool({
      name: 'update_todo',
      description: 'IDでチケットを1件更新する。変更しない項目はnull。詳細を空にする場合は空文字列を渡す。',
      parameters: z.object({
        id: z.string(), title: z.string().nullable(), details: z.string().nullable(), status: ticketStatus.nullable(),
      }),
      async execute({ id, title, details, status }): Promise<ToolResult> {
        const fields = ticketPatch.safeParse({
          title: title ?? undefined,
          details: details === null ? undefined : details.trim() || null,
          status: status ?? undefined,
        });
        if (!fields.success) return { ok: false, message: '変更内容を確認してください。' };
        const current = await readTicket(userId, id);
        if (!current) return missing;
        signal.throwIfAborted();
        const ticket = await updateTicket(userId, id, fields.data, current.revision);
        if (!ticket) return { ok: false, message: 'チケットが更新または削除されました。現在の内容を確認してください。' };
        await onSaved(ticket);
        return { ok: true, ticket };
      },
    }),
    tool({
      name: 'delete_todo',
      description: 'IDでチケットを1件指定し、画面に削除確認を出す。ユーザーがボタンで承認するまで削除しない。',
      parameters: z.object({ id: z.string() }),
      async execute({ id }): Promise<ToolResult> {
        const ticket = await readTicket(userId, id);
        if (!ticket) return missing;
        signal.throwIfAborted();
        const approvalId = await requestDeletion(conversationId, ticket);
        return { ok: true, ticket: ticketSchema.parse(ticket), approvalId };
      },
    }),
  ];
}
