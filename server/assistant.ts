import { Agent, OpenAIProvider, Runner, setSensitiveDataLoggingEnabled, tool } from '@openai/agents';
import OpenAI from 'openai';
import type { ResponseStreamEvent } from 'openai/resources/responses/responses';
import type { z } from 'zod';
import { ticketInput, type ChatEvent, type Ticket } from '../src/contracts';

export function runAssistant(
  message: string,
  apiKey: string,
  signal: AbortSignal,
  save: (input: z.infer<typeof ticketInput>) => Ticket,
  send: (event: ChatEvent) => Promise<void>,
) {
  setSensitiveDataLoggingEnabled(false);
  const client = new OpenAI({ apiKey, logLevel: 'off', maxRetries: 1 });
  const runner = new Runner({
    modelProvider: new OpenAIProvider({ openAIClient: client }),
    tracingDisabled: true,
    traceIncludeSensitiveData: false,
  });
  const agent = new Agent({
    name: 'チケットアシスタント',
    model: process.env.OPENAI_MODEL?.trim() || 'gpt-6-luna',
    instructions: [
      '日本語で簡潔に回答する。',
      'ユーザーが具体的なチケットの追加を依頼したときだけ create_todo を1回呼ぶ。',
      '1メッセージで追加できるチケットは1件。候補が複数ある場合や、タイトルが特定できない場合は確認する。',
      'ユーザーが指定していない詳細は null にする。',
      'ツールからチケットが返った場合だけ、追加できたと伝える。',
    ].join('\n'),
    modelSettings: {
      store: false,
      maxTokens: 650,
      parallelToolCalls: false,
      reasoning: { effort: 'low' },
    },
    tools: [
      tool({
        name: 'create_todo',
        description: '明確なタイトルがあるチケットを1件保存する。',
        parameters: ticketInput,
        async execute(input) {
          const ticket = save(input);
          await send({ type: 'ticket', ticket });
          return ticket;
        },
      }),
    ],
  });

  return streamAssistant();

  async function streamAssistant() {
    const result = await runner.run(agent, message, { stream: true, signal, maxTurns: 3 });
    for await (const event of result) {
      if (event.type !== 'raw_model_stream_event' || event.data.type !== 'model') continue;
      const raw = event.data.event as ResponseStreamEvent;
      if (raw.type === 'response.output_text.delta' || raw.type === 'response.refusal.delta') {
        await send({ type: 'text', delta: raw.delta });
      }
    }
    await result.completed;
  }
}
