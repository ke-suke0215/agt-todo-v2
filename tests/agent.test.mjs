import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { EventSourceParserStream } from 'eventsource-parser/stream';

const origin = 'http://127.0.0.1:5173';

function api(path, input, signal) {
  return fetch(origin + path, {
    signal: signal ?? AbortSignal.timeout(180_000),
    redirect: 'error',
    ...(input ? {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    } : {}),
  });
}

async function json(path, input) {
  const response = await api(path, input);
  assert.equal(response.status, 200, path);
  return response.json();
}

async function chat(message, { conversationId, requestId = randomUUID() } = {}) {
  const response = await api('/api/chat', { message, conversationId, requestId, effort: 'low' });
  assert.equal(response.status, 200, message);
  assert.match(response.headers.get('Content-Type') ?? '', /^text\/event-stream/);
  const events = [];
  const names = new Map();
  const tools = [];
  const stream = response.body.pipeThrough(new TextDecoderStream()).pipeThrough(new EventSourceParserStream());
  for await (const event of stream) {
    const data = JSON.parse(event.data);
    assert.notEqual(data.type, 'error', data.message);
    events.push(data);
    if (data.type === 'tool_start') names.set(data.id, data.name);
    if (data.type === 'tool_result') tools.push({ name: names.get(data.id), ...data });
  }
  assert.equal(events.at(-1)?.type, 'done');
  return {
    conversationId: events.find((event) => event.type === 'conversation')?.id,
    events,
    results: (name) => tools.filter((item) => item.name === name && item.result.ok).map((item) => item.result),
    approvals: tools.flatMap((item) => item.approval ? [item.approval] : []),
  };
}

test('agent tools and approval work against the local Workers and D1 runtime', { timeout: 300_000 }, async () => {
  assert.equal((await json('/api/session')).viewer?.local, true, 'Start npm run dev:local before testing');
  const marker = `回帰テスト${randomUUID().slice(0, 6)}`;
  const requestId = randomUUID();
  const purchase = `${marker} 牛乳を買う`;
  const reading = `${marker} 文庫を一章めくる`;
  const creation = `チケットを3件、別々に追加して。タイトル「${reading}」、詳細「小説を読む」、Todo。タイトル「${purchase}」、詳細「スーパー」、In Progress。タイトル「${purchase}」、詳細「コンビニ」、Backlog。`;

  const run = await chat(creation, { requestId });
  const { conversationId } = run;
  assert.ok(conversationId);
  const created = run.results('create_todo').map(({ ticket }) => ticket);
  assert.equal(created.length, 3);
  assert.deepEqual(created.map((ticket) => ticket.status).sort(), ['backlog', 'in_progress', 'todo']);

  const repeated = await chat(creation, { requestId });
  assert.equal(repeated.conversationId, conversationId);
  assert.ok(repeated.events.some((event) => event.type === 'replay'));
  assert.equal((await json('/api/tickets')).tickets.filter((ticket) => ticket.title.includes(marker)).length, 3);

  const context = { conversationId };
  const ambiguous = await chat(`「${purchase}」を完了にして。どちらか1件だけ。`, context);
  assert.ok(ambiguous.results('search_todos').some(({ matches }) =>
    matches.filter((match) => match.title === purchase).length === 2));
  assert.equal(ambiguous.results('update_todo').length, 0);
  const target = created.find((ticket) => ticket.details === 'スーパー');
  assert.ok(target);

  const detail = await chat(`チケットID ${target.id} の現在の詳細を確認して。`, context);
  assert.equal(detail.results('get_todo')[0]?.ticket.id, target.id);
  const updated = await chat(`ID ${target.id} のタイトルを「${marker} 牛乳と卵」にし、詳細を空欄にして、In Review に更新して。`, context);
  assert.equal(updated.results('update_todo')[0]?.ticket.status, 'in_review');
  assert.equal(updated.results('update_todo')[0]?.ticket.details, null);

  const search = await chat(`「${marker}」とタイトルにあるものの中で、小説や書籍を読む系のチケットだけ探して。買い物は除いて。`, context);
  assert.ok(search.results('search_todos_by_meaning')[0]?.matches.some((ticket) => ticket.title === reading));
  assert.ok(!search.results('search_todos_by_meaning')[0]?.matches.some((ticket) => ticket.title.includes('牛乳')));

  const deletion = await chat(`ID ${target.id} の削除確認を表示して。`, context);
  const [approval] = deletion.approvals;
  assert.equal(approval?.state, 'pending');
  assert.equal(approval.ticket.id, target.id);
  assert.ok((await json('/api/tickets')).tickets.some((ticket) => ticket.id === target.id));
  const path = `/api/chat/conversations/${conversationId}`;
  assert.ok((await json(path)).messages.some((item) => item.approval?.id === approval.id));

  const refresh = await chat(`削除はせず、ID ${target.id} の詳細を「冷蔵棚を確認」に更新して。`, context);
  assert.equal(refresh.results('update_todo')[0]?.ticket.details, '冷蔵棚を確認');
  const decision = `${path}/delete-approvals/${approval.id}`;
  const stale = await json(decision, { decision: 'approve', revision: approval.revision });
  assert.equal(stale.state, 'changed');
  assert.ok(stale.revision > approval.revision);
  assert.ok((await json('/api/tickets')).tickets.some((ticket) => ticket.id === target.id));

  const confirmed = { decision: 'approve', revision: stale.revision };
  assert.deepEqual(await json(decision, confirmed), { state: 'deleted' });
  assert.deepEqual(await json(decision, confirmed), { state: 'deleted' });
  assert.ok(!(await json('/api/tickets')).tickets.some((ticket) => ticket.id === target.id));
  assert.ok((await json(path)).messages.some((item) => item.approval?.state === 'deleted'));
});
