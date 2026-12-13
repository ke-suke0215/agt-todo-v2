import { z } from 'zod';
import { ticketSchema, toolResult, type ToolResult } from '../src/contracts';

export function readToolArgs(value: string) {
  try {
    const parsed = z.json().safeParse(JSON.parse(value));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function readToolResult(value: unknown): ToolResult {
  // Older conversations stored the ticket directly as the tool response.
  const parsed = typeof value === 'string' ? readToolArgs(value) : value;
  const result = toolResult.safeParse(parsed);
  if (result.success) return result.data;
  const legacy = ticketSchema.safeParse(parsed);
  if (legacy.success) return { ok: true, ticket: legacy.data };
  return { ok: false, message: 'ツール結果を読み込めませんでした。' };
}
