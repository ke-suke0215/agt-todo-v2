import { useState } from 'react';
import { ticketStatuses, toolLabels, type ChatItem, type DeleteApproval, type DeleteDecision } from '../contracts';

const labels = new Map(ticketStatuses);
const decisionText = {
  deleted: 'チケットを削除しました。',
  cancelled: '削除を取り消しました。',
  missing: 'チケットはすでに存在しません。',
  expired: '削除確認の有効期限が切れました。必要ならもう一度依頼してください。',
};

export function ChatActivity({ item, openTicket, decide, pending = false }: {
  item: ChatItem;
  pending?: boolean;
  openTicket: (id: string) => void;
  decide: (approvalId: string, ticketId: string, decision: DeleteDecision) => Promise<void>;
}) {
  if (item.kind === 'user' || item.kind === 'assistant') {
    return <p className={item.kind === 'user' ? 'user-message' : 'assistant-message'}>{item.text}</p>;
  }
  if (item.kind === 'reasoning') {
    return <details className="agent-activity"><summary>推論の要約</summary><p>{item.text}</p></details>;
  }
  if (item.kind !== 'tool') return null;
  const { result, approval } = item;

  return <section className="agent-activity" aria-label={toolLabels[item.name]}>
    <strong>{toolLabels[item.name]}</strong>
    {!result && <p role="status">{pending ? '実行中…' : '結果を取得できませんでした。'}</p>}
    {result && !result.ok && <p>{result.message}</p>}
    {result?.ok && 'matches' in result && <>
      <p>{result.mode === 'meaning' ? '意味検索' : 'キーワード検索'} · {result.total}件{result.total > result.matches.length && `（先頭${result.matches.length}件）`}</p>
      {!!result.matches.length && <ul className="agent-results">
        {result.matches.map(({ id, title, status }) => <li key={id}>
          <button className="toolbar-button" onClick={() => openTicket(id)}>{title} · {labels.get(status)}</button>
        </li>)}
      </ul>}
    </>}
    {result?.ok && 'ticket' in result && !('approvalId' in result) && <button className="toolbar-button" onClick={() => openTicket(result.ticket.id)}>
      {result.ticket.title} · {labels.get(result.ticket.status)}
    </button>}
    <details className="agent-tool-data">
      <summary>ツールの詳細</summary>
      <p>引数</p><pre>{JSON.stringify(item.args, null, 2)}</pre>
      {result && <><p>実行結果</p><pre>{JSON.stringify(result, null, 2)}</pre></>}
    </details>
    {approval && <ApprovalCard approval={approval} decide={decide} />}
  </section>;
}

function ApprovalCard({ approval, decide }: {
  approval: DeleteApproval;
  decide: (approvalId: string, ticketId: string, decision: DeleteDecision) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!('ticket' in approval)) return <p role="status">{decisionText[approval.state]}</p>;
  const { id, revision, ticket } = approval;

  async function submit(decision: DeleteDecision) {
    setBusy(true);
    setError('');
    try {
      await decide(id, ticket.id, decision);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '削除確認を送信できませんでした。');
    } finally {
      setBusy(false);
    }
  }

  return <div className="delete-approval">
    {approval.state === 'changed' && <p role="status">チケットが変更されました。最新の内容を確認してください。</p>}
    <p><strong>{ticket.title}</strong> · {labels.get(ticket.status)}</p>
    {ticket.details && <p>{ticket.details}</p>}
    <div className="approval-actions">
      <button className="outline-button" disabled={busy} onClick={() => void submit({ decision: 'cancel' })}>キャンセル</button>
      <button className="outline-button danger-button" disabled={busy} onClick={() => void submit({ decision: 'approve', revision })}>削除する</button>
    </div>
    {error && <p role="alert">{error}</p>}
  </div>;
}
