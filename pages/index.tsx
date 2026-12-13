import { auth } from 'void/client';
import {
  ArrowUp, Check, Circle, CircleCheck, CircleDashed, CircleDot, CirclePlay, CircleX,
  ChevronDown, ChevronRight, Command, History, List, LogOut, Plus, Search,
  Sparkles, Ticket as TicketIcon, X,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createTicket, getConversationMessages, getConversations, getSession, getTickets, streamChat, submitDeleteDecision } from '../src/api';
import { ChatActivity } from '../src/components/chat-activity';
import {
  chatMessageLimit, reasoningEffort, reasoningEfforts, ticketDetailsLimit, ticketStatuses, type ChatEvent, type ChatItem,
  type Conversation, type DeleteApproval, type DeleteDecision, type ReasoningEffort, type Ticket, type Viewer,
} from '../src/contracts';
import '../src/styles.css';

const statusIcons = {
  backlog: CircleDashed,
  todo: Circle,
  in_progress: CirclePlay,
  in_review: CircleDot,
  done: CircleCheck,
  canceled: CircleX,
};
const shortDate = new Intl.DateTimeFormat('ja-JP', { month: 'numeric', day: 'numeric' });
const longDate = new Intl.DateTimeFormat('ja-JP', { dateStyle: 'long' });
const conversationDate = new Intl.DateTimeFormat('ja-JP', { dateStyle: 'medium', timeStyle: 'medium' });

function errorText(error: unknown) {
  return error instanceof Error && !(error instanceof TypeError)
    ? error.message
    : 'サーバーに接続できませんでした。';
}

export default function Home() {
  const [session, setSession] = useState<Awaited<ReturnType<typeof getSession>>>();
  const [error, setError] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    getSession(controller.signal).then(setSession).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(errorText(failure));
    });
    return () => controller.abort();
  }, []);

  async function signIn() {
    setSigningIn(true);
    setError('');
    try {
      const result = await auth.signIn.social({ provider: 'google', callbackURL: '/' });
      if (result.error) throw new Error('Google ログインを開始できませんでした。');
    } catch (failure) {
      setError(errorText(failure));
      setSigningIn(false);
    }
  }

  async function signOut() {
    try {
      const result = await auth.signOut();
      if (result.error) throw new Error('ログアウトできませんでした。');
      if (session) setSession({ ...session, viewer: null });
    } catch (failure) {
      setError(errorText(failure));
    }
  }

  if (session?.viewer) {
    return <Desk viewer={session.viewer} signOut={signOut} authError={error} chatReady={session.chatReady} />;
  }
  return (
    <main className="login">
      <section className="login-card">
        <span className="brand-icon"><TicketIcon size={20} /></span>
        <h1>Ticket Desk</h1>
        {session
          ? <button className="login-button" onClick={signIn} disabled={signingIn || !session.googleReady}>
              {signingIn ? 'ログイン中…' : 'Google でログイン'}
            </button>
          : !error && <p role="status">読み込み中…</p>}
        {session && !session.googleReady && <p>Google ログインは未設定です。</p>}
        {windowError(session) && <p role="alert">Google ログインに失敗しました。設定とアカウントを確認してください。</p>}
        {error && <p role="alert">{error}</p>}
      </section>
    </main>
  );
}

function windowError(session: Awaited<ReturnType<typeof getSession>> | undefined) {
  return session && new URLSearchParams(window.location.search).has('error');
}

type ChatTurn = {
  requestId: string;
  message: string;
  effort: ReasoningEffort;
  items: ChatItem[];
  saved: boolean;
  error?: string;
  pending: boolean;
};

function updateChatItems(items: ChatItem[], event: ChatEvent): ChatItem[] {
  if (event.type === 'text' || event.type === 'reasoning') {
    const kind = event.type === 'text' ? 'assistant' : 'reasoning';
    const existing = items.find((item) => item.id === event.id && item.kind === kind);
    if (existing && 'text' in existing) {
      return items.map((item) => item === existing ? { ...existing, text: existing.text + event.delta } : item);
    }
    return [...items, { kind, id: event.id, text: event.delta }];
  }
  if (event.type === 'tool_start') {
    return [...items, { kind: 'tool', id: event.id, name: event.name, args: event.args }];
  }
  if (event.type === 'tool_result') {
    return items.map((item) => item.kind === 'tool' && item.id === event.id
      ? { ...item, result: event.result, approval: event.approval } : item);
  }
  return items;
}

function setApproval(items: ChatItem[], id: string, approval: DeleteApproval) {
  return items.map((item) => item.kind === 'tool' && item.result?.ok &&
    'approvalId' in item.result && item.result.approvalId === id ? { ...item, approval } : item);
}

function Desk({ viewer, signOut, authError, chatReady }: {
  viewer: Viewer;
  signOut: () => Promise<void>;
  authError: string;
  chatReady: boolean;
}) {
  const [tickets, setTickets] = useState<Ticket[]>();
  const [listError, setListError] = useState('');
  const [collapsed, setCollapsed] = useState<Set<Ticket['status']>>(new Set());
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  const [draft, setDraft] = useState<{ requestId: string; status: Ticket['status'] }>();
  const [query, setQuery] = useState('');
  const [showEmpty, setShowEmpty] = useState(false);
  const [created, setCreated] = useState<Ticket>();
  const [message, setMessage] = useState('');
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [active, setActive] = useState(false);
  const [savedMessages, setSavedMessages] = useState<ChatItem[]>([]);
  const [effort, setEffort] = useState<ReasoningEffort>('low');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [messagesReady, setMessagesReady] = useState(true);
  const conversationId = useRef<string | undefined>(undefined);
  const ticketsVersion = useRef(0);
  const historyRequest = useRef<AbortController | null>(null);
  const inFlight = useRef<AbortController | null>(null);
  const streams = useRef(new Set<AbortController>());
  const composer = useRef<HTMLTextAreaElement>(null);
  const assistantLauncher = useRef<HTMLButtonElement>(null);
  const chatEnd = useRef<HTMLDivElement>(null);
  const followChat = useRef(true);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    loadTickets(controller.signal).catch((failure: unknown) => {
      if (!controller.signal.aborted) setListError(errorText(failure));
    });
    return () => {
      controller.abort();
      for (const stream of streams.current) stream.abort();
      historyRequest.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (followChat.current) chatEnd.current?.scrollIntoView({ block: 'nearest' });
  }, [turns, savedMessages, assistantOpen, historyOpen]);

  useEffect(() => {
    function shortcuts(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.altKey || draft) return;
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]')) return;
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault();
        setAssistantOpen(true);
        requestAnimationFrame(() => composer.current?.focus());
      } else if (!event.metaKey && !event.ctrlKey && event.key.toLowerCase() === 'c') {
        event.preventDefault();
        setDraft({ requestId: crypto.randomUUID(), status: 'todo' });
      } else if (!event.metaKey && !event.ctrlKey && event.key === '/') {
        event.preventDefault();
        setSelectedTicket(null);
        requestAnimationFrame(() => search.current?.focus());
      }
    }
    window.addEventListener('keydown', shortcuts);
    return () => window.removeEventListener('keydown', shortcuts);
  }, [draft]);

  function addTicket(ticket: Ticket) {
    ticketsVersion.current++;
    setTickets((previous) => previous?.some(({ id }) => id === ticket.id)
      ? previous.map((item) => item.id === ticket.id ? ticket : item)
      : [ticket, ...(previous ?? [])]);
    setSelectedTicket((previous) => previous?.id === ticket.id ? ticket : previous);
    setCollapsed((previous) => {
      const next = new Set(previous);
      next.delete(ticket.status);
      return next;
    });
    setQuery('');
    setListError('');
  }

  function openDraft(status: Ticket['status'] = 'todo') {
    setCreated(undefined);
    setDraft({ requestId: crypto.randomUUID(), status });
  }

  function openAssistant() {
    setAssistantOpen(true);
    requestAnimationFrame(() => composer.current?.focus());
  }

  function closeAssistant() {
    setAssistantOpen(false);
    assistantLauncher.current?.focus();
  }

  function toggleStatus(status: Ticket['status']) {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(status)) next.delete(status);
      else next.add(status);
      return next;
    });
  }

  function switchConversation(id?: string) {
    inFlight.current = null;
    historyRequest.current?.abort();
    setHistoryOpen(false);
    setHistoryLoading(false);
    setHistoryError('');
    setActive(false);
    setTurns([]);
    setSavedMessages([]);
    setMessage('');
    setMessagesReady(!id);
    followChat.current = true;
    conversationId.current = id;
  }

  async function loadHistory<T>(load: (signal: AbortSignal) => Promise<T>, apply: (value: T) => void) {
    historyRequest.current?.abort();
    const controller = new AbortController();
    historyRequest.current = controller;
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const result = await load(controller.signal);
      if (!controller.signal.aborted) apply(result);
    } catch (failure) {
      if (!controller.signal.aborted) setHistoryError(errorText(failure));
    } finally {
      if (historyRequest.current === controller) {
        historyRequest.current = null;
        setHistoryLoading(false);
      }
    }
  }

  function openHistory() {
    setHistoryOpen(true);
    setConversations([]);
    void loadHistory(getConversations, setConversations);
  }

  function openConversation(id: string) {
    switchConversation(id);
    void loadHistory((signal) => getConversationMessages(id, signal), (loaded) => {
      setSavedMessages(loaded);
      setMessagesReady(true);
    });
  }

  async function loadTickets(signal: AbortSignal) {
    let version: number;
    let loaded: Ticket[];
    do {
      version = ticketsVersion.current;
      loaded = await getTickets(signal);
      signal.throwIfAborted();
    } while (version !== ticketsVersion.current);
    setTickets(loaded);
    setSelectedTicket((item) => item ? loaded.find(({ id }) => id === item.id) ?? null : null);
    return loaded;
  }

  async function decide(approvalId: string, ticketId: string, decision: DeleteDecision) {
    const id = conversationId.current;
    if (!id) return;
    const approval = await submitDeleteDecision(id, approvalId, decision);
    if (approval.state === 'deleted' || approval.state === 'missing') {
      ticketsVersion.current++;
      setTickets((current) => current?.filter((ticket) => ticket.id !== ticketId));
      setSelectedTicket((current) => current?.id === ticketId ? null : current);
    } else if (approval.state === 'changed') {
      addTicket(approval.ticket);
    }
    if (conversationId.current !== id) return;
    setSavedMessages((items) => setApproval(items, approvalId, approval));
    setTurns((current) => current.map((turn) => ({ ...turn, items: setApproval(turn.items, approvalId, approval) })));
  }

  function openTicketById(id: string) {
    const ticket = tickets?.find((item) => item.id === id);
    if (ticket) setSelectedTicket(ticket);
  }

  async function send(requestId: string, text: string, effort: ReasoningEffort, retry = false) {
    if (inFlight.current) return;
    const controller = new AbortController();
    inFlight.current = controller;
    streams.current.add(controller);
    setActive(true);
    const update = (change: (turn: ChatTurn) => ChatTurn) => {
      setTurns((previous) => previous.map((turn) => turn.requestId === requestId ? change(turn) : turn));
    };
    if (retry) update((turn) => ({ ...turn, items: [], error: undefined, pending: true }));
    else setTurns((previous) => [...previous, { requestId, message: text, effort, items: [], pending: true, saved: false }]);

    try {
      let replayed = false;
      await streamChat({ requestId, message: text, effort, conversationId: conversationId.current }, controller.signal, (event) => {
        if (event.type === 'ticket') addTicket(event.ticket);
        if (inFlight.current !== controller || controller.signal.aborted) return;
        if (event.type === 'conversation') conversationId.current = event.id;
        if (event.type === 'replay') replayed = true;
        if (event.type === 'ticket') update((turn) => ({ ...turn, saved: true }));
        if (event.type === 'text' || event.type === 'reasoning' || event.type === 'tool_start' || event.type === 'tool_result')
          update((turn) => ({ ...turn, items: updateChatItems(turn.items, event) }));
      });
      if (replayed) {
        await loadTickets(controller.signal).catch(() => {});
        if (inFlight.current === controller && conversationId.current) openConversation(conversationId.current);
      }
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (inFlight.current === controller) update((turn) => ({ ...turn, error: errorText(failure) }));
      await loadTickets(controller.signal).catch(() => {});
    } finally {
      streams.current.delete(controller);
      if (inFlight.current === controller && !controller.signal.aborted) {
        inFlight.current = null;
        update((turn) => ({ ...turn, pending: false }));
        setActive(false);
      }
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const text = message.trim();
    if (!text || inFlight.current || historyOpen || !messagesReady || !chatReady) return;
    followChat.current = true;
    setMessage('');
    void send(crypto.randomUUID(), text, effort);
  }

  const term = query.trim().toLowerCase();
  const matching = (tickets ?? []).filter((ticket) =>
    !term || [ticket.title, ticket.details].some((value) => value?.toLowerCase().includes(term)),
  );

  return (
    <div className="workspace">
      <aside className="sidebar" aria-label="ナビゲーション">
        <div className="brand"><span className="brand-icon"><TicketIcon size={17} /></span>Ticket Desk</div>
        <a className="nav-link" href="/" aria-current="page"><List size={17} /> チケット</a>
        <button className="nav-link nav-action" onClick={openAssistant}><Sparkles size={17} /> アシスタント</button>
        <div className="account">
          <span className="avatar">{viewer.name.slice(0, 1)}</span>
          <div className="account-name"><strong>{viewer.name}</strong><span>{viewer.local ? 'ローカル開発' : viewer.email}</span></div>
          {!viewer.local && <button className="icon-button" title="ログアウト" aria-label="ログアウト" onClick={signOut}><LogOut size={16} /></button>}
        </div>
        {authError && <p className="error" role="alert">{authError}</p>}
      </aside>
      <div className="main-frame">
        <main className="board">
          <header className="board-header">
            {selectedTicket ? <nav className="breadcrumb" aria-label="現在の位置">
              <button className="toolbar-button" onClick={() => setSelectedTicket(null)}>チケット</button>
              <ChevronRight size={13} aria-hidden="true" />
              <span aria-current="page">{selectedTicket.title}</span>
            </nav> : <h1>チケット</h1>}
            <div className="header-actions">
              <button className="toolbar-button new-ticket" onClick={() => openDraft()}><Plus size={15} /> 新規チケット <kbd>C</kbd></button>
            </div>
          </header>
          {selectedTicket ? <TicketDetail ticket={selectedTicket} /> : <>
            <div className="list-toolbar">
              <label className="empty-toggle"><input type="checkbox" checked={showEmpty} onChange={(event) => setShowEmpty(event.target.checked)} /> 空のグループ</label>
              <label className="list-search"><Search size={14} /><input ref={search} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="チケットを検索" aria-label="チケットを検索" /><kbd>/</kbd></label>
            </div>
            {listError && <p className="board-message error" role="alert">{listError}</p>}
            {!tickets && !listError && <p className="board-message" role="status">読み込み中…</p>}
            {tickets && !matching.length && <div className="list-empty">
              <TicketIcon size={22} />
              <h2>{term ? '一致するチケットがありません' : 'チケットはまだありません'}</h2>
              {!term && <button className="outline-button" onClick={() => openDraft()}><Plus size={15} /> 新規チケット</button>}
            </div>}
            {tickets && <div className="groups">
              {ticketStatuses.map(([status, label]) => {
                const Icon = statusIcons[status];
                const group = matching.filter((ticket) => ticket.status === status);
                if (!group.length && (!showEmpty || term)) return null;
                const expanded = !collapsed.has(status);
                return (
                  <section key={status} className="status-group">
                    <div className="group-header">
                      <h2><button className="group-toggle" onClick={() => toggleStatus(status)} aria-expanded={expanded} aria-controls={`group-${status}`}>
                        {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                        <Icon size={15} className={`status-icon ${status}`} /> {label} <span>{group.length}</span>
                      </button></h2>
                      <button className="group-add" aria-label={`${label} にチケットを追加`} onClick={() => openDraft(status)}><Plus size={15} /></button>
                    </div>
                    <ul id={`group-${status}`} hidden={!expanded}>
                      {group.map((ticket) => <li key={ticket.id}>
                        <button className="ticket-row" onClick={() => setSelectedTicket(ticket)}>
                          <Icon size={15} className={`status-icon ${status}`} />
                          <span className="ticket-title">{ticket.title}</span>
                          <time dateTime={ticket.createdAt}>{shortDate.format(new Date(ticket.createdAt))}</time>
                          <ChevronRight className="row-chevron" size={15} />
                        </button>
                      </li>)}
                    </ul>
                  </section>
                );
              })}
            </div>}
          </>}
        </main>
        {assistantOpen && <aside className="assistant" id="assistant" aria-label="アシスタント" onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            closeAssistant();
          }
        }}>
          <header className="assistant-header">
            <Sparkles size={16} /><h2>アシスタント</h2>
            <div className="assistant-actions">
              <button className="toolbar-button" onClick={() => { switchConversation(); requestAnimationFrame(() => composer.current?.focus()); }}><Plus size={14} /> 新しい会話</button>
              <button className="toolbar-button" aria-pressed={historyOpen} onClick={openHistory}><History size={14} /> 履歴</button>
              <button className="icon-button" onClick={closeAssistant} aria-label="アシスタントを閉じる"><X size={16} /></button>
            </div>
          </header>
          {historyOpen ? <section className="chat-log" aria-label="会話履歴">
            <div className="history-header">
              <h3>会話履歴</h3>
              <button className="toolbar-button" onClick={() => {
                historyRequest.current?.abort();
                setHistoryOpen(false);
                setHistoryError('');
                if (!messagesReady && conversationId.current) openConversation(conversationId.current);
              }}>会話に戻る</button>
            </div>
            {historyLoading && <p role="status">読み込み中…</p>}
            {historyError && <div className="turn-error" role="alert"><p>{historyError}</p>
              <button className="outline-button" onClick={openHistory}>再試行</button>
            </div>}
            {!historyLoading && !historyError && !conversations.length && <p>保存された会話はまだありません。</p>}
            <ul className="conversation-list">
              {conversations.map(({ id, updatedAt, title }) => <li key={id}>
                <button className="toolbar-button" onClick={() => openConversation(id)}>
                  <span>{title ?? 'タイトルなし'}</span>
                  <time dateTime={updatedAt}>{conversationDate.format(new Date(updatedAt))}</time>
                  <ChevronRight size={14} />
                </button>
              </li>)}
            </ul>
          </section> : <>
            <div className="chat-log" role="log" aria-label="チャット" onScroll={(event) => {
              const log = event.currentTarget;
              followChat.current = log.scrollHeight - log.scrollTop - log.clientHeight < 64;
            }}>
              {historyLoading && <p role="status">読み込み中…</p>}
              {historyError && <div className="turn-error" role="alert"><p>{historyError}</p>
                <button className="outline-button" onClick={() => {
                  if (conversationId.current) openConversation(conversationId.current);
                }}>再試行</button>
              </div>}
              {messagesReady && !turns.length && !savedMessages.length && <div className="chat-empty">
                <span className="chat-empty-icon"><Sparkles size={22} /></span>
                <p>チケットの追加、検索、変更を依頼できます。</p>
                <button className="prompt" disabled={!chatReady} onClick={() => { setMessage('牛乳を買うを追加して'); composer.current?.focus(); }}>
                  牛乳を買うを追加して
                </button>
              </div>}
              {savedMessages.map((item) => <div className="turn" key={item.id}>
                <ChatActivity item={item} openTicket={openTicketById} decide={decide} />
              </div>)}
              {turns.map((turn) => <section className="turn" key={turn.requestId}>
                <p className="user-message">{turn.message}</p>
                {turn.items.map((item) => <ChatActivity key={item.id} item={item} pending={turn.pending} openTicket={openTicketById} decide={decide} />)}
                {turn.pending && !turn.items.length && <p className="assistant-message" role="status">応答中…</p>}
                {turn.error && <div className="turn-error" role="alert"><p>{turn.error}</p>
                  {!turn.saved && <button className="outline-button" disabled={active || !chatReady} onClick={() => void send(turn.requestId, turn.message, turn.effort, true)}>再試行</button>}
                  <button className="outline-button" onClick={openHistory}>履歴を確認</button>
                </div>}
              </section>)}
              <div ref={chatEnd} />
            </div>
            <form className="composer" onSubmit={submit}>
              {!chatReady && <p role="status">チャットを使うには OpenAI API キーを設定してください。</p>}
              <label className="visually-hidden" htmlFor="message">メッセージ</label>
              <textarea id="message" ref={composer} value={message} placeholder="メッセージを入力…" maxLength={chatMessageLimit} rows={2} disabled={!messagesReady || !chatReady}
                onChange={(event) => setMessage(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }} />
              <div className="composer-footer">
                <label className="reasoning-effort">推論
                  <select value={effort} disabled={!chatReady} onChange={(event) => setEffort(reasoningEffort.parse(event.target.value))}>
                    {reasoningEfforts.map((level) => <option key={level} value={level}>{level}</option>)}
                  </select>
                </label>
                <span title="⌘ / Ctrl + Enter で入力欄に移動"><Command size={13} /> ↵</span>
                <button className="send-button" type="submit" disabled={!message.trim() || active || !messagesReady || !chatReady} aria-label="送信"><ArrowUp size={18} /></button>
              </div>
            </form>
          </>}
        </aside>}
      </div>
      <div className="utility-bar">
        <button ref={assistantLauncher} className="toolbar-button assistant-launcher" onClick={assistantOpen ? closeAssistant : openAssistant}
          aria-expanded={assistantOpen} aria-controls={assistantOpen ? 'assistant' : undefined}>
          <Sparkles size={14} /> アシスタント
        </button>
      </div>
      {draft && <TicketComposer key={draft.requestId} draft={draft} close={() => setDraft(undefined)} saved={(ticket) => {
        addTicket(ticket);
        setDraft(undefined);
        setCreated(ticket);
      }} />}
      {created && <div className="creation-notice">
        <span role="status"><CircleCheck size={17} /> チケットを作成しました</span>
        <button className="notice-action" onClick={() => { setSelectedTicket(created); setCreated(undefined); }}>開く</button>
        <button className="icon-button" aria-label="通知を閉じる" onClick={() => setCreated(undefined)}><X size={15} /></button>
      </div>}
    </div>
  );
}

function TicketDetail({ ticket }: { ticket: Ticket }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const Icon = statusIcons[ticket.status];
  const label = ticketStatuses.find(([value]) => value === ticket.status)?.[1];
  useEffect(() => { heading.current?.focus(); }, [ticket.id]);

  return <section className="ticket-detail" aria-label="チケット詳細">
    <article className="detail-content">
      <h1 ref={heading} tabIndex={-1}>{ticket.title}</h1>
      {ticket.details && <p className="detail-description">{ticket.details}</p>}
    </article>
    <aside className="detail-properties">
      <h2>プロパティ</h2>
      <dl>
        <div><dt>ステータス</dt><dd><Icon size={16} className={`status-icon ${ticket.status}`} />{label}</dd></div>
        <div><dt>作成日</dt><dd><time dateTime={ticket.createdAt}>{longDate.format(new Date(ticket.createdAt))}</time></dd></div>
      </dl>
    </aside>
  </section>;
}

function TicketComposer({ draft, close, saved }: {
  draft: { requestId: string; status: Ticket['status'] };
  close: () => void;
  saved: (ticket: Ticket) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState(draft.status);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    title.current?.focus();
    return () => element?.close();
  }, []);

  async function submitTicket(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const titleValue = String(fields.get('title') ?? '').trim();
    if (!titleValue) {
      setError('タイトルを入力してください。');
      title.current?.focus();
      return;
    }
    setError('');
    setSaving(true);
    try {
      saved(await createTicket({
        requestId: draft.requestId, status, title: titleValue,
        details: String(fields.get('details') ?? '').trim() || null,
      }));
    } catch (failure) {
      setError(errorText(failure));
      setSaving(false);
    }
  }

  return <dialog ref={dialog} className="ticket-dialog" aria-labelledby="dialog-heading" onCancel={(event) => { event.preventDefault(); if (!saving) close(); }}>
    <form onSubmit={submitTicket}>
      <header className="dialog-header">
        <span className="dialog-icon"><TicketIcon size={19} /></span><h2 id="dialog-heading">新規チケット</h2>
        <button type="button" onClick={close} disabled={saving} className="icon-button" aria-label="閉じる"><X size={17} /></button>
      </header>
      <div className="dialog-fields">
        <label className="visually-hidden" htmlFor="ticket-title">タイトル</label>
        <input ref={title} id="ticket-title" name="title" maxLength={200} placeholder="チケットのタイトル" required />
        <label className="visually-hidden" htmlFor="ticket-description">説明</label>
        <textarea id="ticket-description" name="details" maxLength={ticketDetailsLimit} rows={3} placeholder="説明を追加…" />
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <footer className="dialog-footer">
        <StatusPicker status={status} change={setStatus} />
        <button type="submit" className="primary-button" disabled={saving}>{saving ? '作成中…' : 'チケットを作成'}</button>
      </footer>
    </form>
  </dialog>;
}

function StatusPicker({ status, change }: {
  status: Ticket['status'];
  change: (status: Ticket['status']) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const Icon = statusIcons[status];
  const label = ticketStatuses.find(([value]) => value === status)?.[1];
  const options = ticketStatuses.filter(([, name]) => name.toLowerCase().includes(query.trim().toLowerCase()));

  function choose(value: Ticket['status']) {
    change(value);
    menu.current?.hidePopover();
    trigger.current?.focus();
  }

  return <>
    <button ref={trigger} type="button" className="status-select" popoverTarget="ticket-status-options" aria-label={`ステータスを選択: ${label}`}>
      <Icon className={`status-icon ${status}`} size={15} />{label}<ChevronDown size={13} />
    </button>
    <div ref={menu} id="ticket-status-options" popover="auto" className="status-options"
      onToggle={(event) => {
        if (event.currentTarget.matches(':popover-open')) search.current?.focus();
        else setQuery('');
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          const buttons = [...event.currentTarget.querySelectorAll('button')];
          if (buttons.length === 0) return;
          event.preventDefault();
          const focused = buttons.findIndex((button) => button === document.activeElement);
          const direction = event.key === 'ArrowDown' ? 1 : -1;
          const next = focused < 0 ? (direction === 1 ? 0 : buttons.length - 1) : (focused + direction + buttons.length) % buttons.length;
          buttons[next].focus();
        } else if (event.key === 'Enter' && event.target === search.current) {
          event.preventDefault();
          if (options[0]) choose(options[0][0]);
        }
      }}>
      <input ref={search} type="search" aria-label="ステータスを検索" placeholder="ステータスを検索…" value={query} onChange={(event) => setQuery(event.target.value)} />
      <div className="status-choices" role="group" aria-label="ステータス">
        {options.map(([value, name]) => {
          const OptionIcon = statusIcons[value];
          return <button key={value} type="button" aria-pressed={value === status} onClick={() => choose(value)}>
            <OptionIcon className={`status-icon ${value}`} size={15} /><span>{name}</span>{value === status && <Check size={14} />}
          </button>;
        })}
        {!options.length && <p>一致するステータスがありません</p>}
      </div>
    </div>
  </>;
}
