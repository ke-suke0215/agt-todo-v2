import type { Decision } from 'openai/resources/decisions';
import type { ResponseStreamEvent } from 'openai/resources/responses/responses';
import type { ReasoningEffort } from '../src/contracts';

type Attributes = Record<string, string>;
type Span = {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: number;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  attributes: ReturnType<typeof attributes>;
};

function attributes(values: Attributes) {
  return Object.entries(values).map(([key, stringValue]) => ({ key, value: { stringValue } }));
}

function randomHex(bytes: number) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function nanoTime() {
  return (BigInt(Date.now()) * 1_000_000n).toString();
}

export function startChatTrace(model: string, effort: ReasoningEffort, config: {
  publicKey?: string; secretKey?: string; baseUrl?: string;
}) {
  const publicKey = config.publicKey?.trim();
  const secretKey = config.secretKey?.trim();
  if (!publicKey || !secretKey) return;
  const url = new URL('/api/public/otel/v1/traces', config.baseUrl ?? 'https://cloud.langfuse.com');
  if (url.protocol !== 'https:') return;
  const traceId = randomHex(16);
  const spans: Span[] = [];
  const tools = new Map<string, ReturnType<typeof startSpan>>();
  const trace = startSpan('ticket.chat', 'agent');
  let generation: ReturnType<typeof startSpan> | undefined;

  function startSpan(name: string, type: 'agent' | 'tool' | 'generation', parentSpanId?: string) {
    const spanId = randomHex(8);
    const startTimeUnixNano = nanoTime();
    return {
      id: spanId,
      finish(level: 'DEFAULT' | 'WARNING' | 'ERROR', extra: Attributes = {}) {
        spans.push({
          traceId, spanId, parentSpanId, name, kind: 1, startTimeUnixNano, endTimeUnixNano: nanoTime(),
          attributes: attributes({
            'langfuse.trace.name': 'ticket.chat',
            'langfuse.observation.type': type,
            'langfuse.observation.level': level,
            ...extra,
          }),
        });
      },
    };
  }

  return {
    startTool(id: string, name: string) {
      tools.set(id, startSpan(name, 'tool', trace.id));
    },
    finishTool(id: string, ok: boolean) {
      tools.get(id)?.finish(ok ? 'DEFAULT' : 'ERROR');
      tools.delete(id);
    },
    startDecision(model: string, toolCallId?: string) {
      const parent = toolCallId ? tools.get(toolCallId) : undefined;
      const decision = startSpan('openai.decisions', 'generation', parent?.id ?? trace.id);
      return (ok: boolean, usage?: Decision.Usage) => {
        const attrs: Attributes = { 'langfuse.observation.model.name': model };
        if (usage) {
          const cached = usage.input_tokens_details?.cached_tokens ?? 0;
          const written = usage.input_tokens_details?.cache_write_tokens ?? 0;
          const input = usage.input_tokens - cached - written;
          const cost = (input * 0.10 + cached * 0.01 + written * 0.125) / 1_000_000;
          attrs['langfuse.observation.usage_details'] = JSON.stringify({
            input, input_cached_tokens: cached, input_cache_write_tokens: written,
            output: usage.output_tokens, total: usage.total_tokens,
          });
          attrs['langfuse.observation.cost_details'] = JSON.stringify({ input: cost, output: 0, total: cost });
        }
        decision.finish(ok ? 'DEFAULT' : 'ERROR', attrs);
      };
    },
    modelEvent(event: ResponseStreamEvent) {
      if (event.type === 'response.created') generation = startSpan('openai.responses', 'generation', trace.id);
      if (event.type !== 'response.completed' && event.type !== 'response.incomplete' && event.type !== 'response.failed') return;
      const usage = event.response.usage;
      const attrs: Attributes = { 'langfuse.observation.model.name': model };
      if (usage) {
        attrs['langfuse.observation.usage_details'] = JSON.stringify({
          input: usage.input_tokens, output: usage.output_tokens, total: usage.total_tokens,
        });
      }
      generation?.finish(event.type === 'response.completed' ? 'DEFAULT' : event.type === 'response.failed' ? 'ERROR' : 'WARNING', attrs);
      generation = undefined;
    },
    async flush(ok: boolean) {
      generation?.finish('WARNING', { 'langfuse.observation.model.name': model });
      for (const tool of tools.values()) tool.finish('WARNING');
      trace.finish(ok ? 'DEFAULT' : 'ERROR', { 'langfuse.observation.metadata.effort': effort });
      try {
        const response = await fetch(url, {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
          headers: {
            Authorization: `Basic ${btoa(`${publicKey}:${secretKey}`)}`,
            'Content-Type': 'application/json',
            'x-langfuse-ingestion-version': '4',
          },
          body: JSON.stringify({ resourceSpans: [{
            resource: { attributes: attributes({ 'service.name': 'ticket-desk' }) },
            scopeSpans: [{ scope: { name: 'ticket-desk.agent' }, spans }],
          }] }),
        });
        if (!response.ok) console.warn('Agent trace export failed', response.status);
        await response.body?.cancel();
      } catch {
        console.warn('Agent trace export failed');
      }
    },
  };
}

export type ChatTrace = NonNullable<ReturnType<typeof startChatTrace>>;
