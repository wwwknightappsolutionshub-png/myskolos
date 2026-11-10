'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Alert, Button, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Tenant = {
  id: string;
  slug: string;
  primary_host: string;
  lifecycle_state: string;
};

type Broadcast = {
  id: string;
  title: string;
  body: string;
  audience: string;
  createdAt: string;
};

type Thread = {
  id: string;
  tenantId: string;
  subject: string;
  updatedAt: string;
};

type Message = {
  id: string;
  senderRealm: string;
  body: string;
  createdAt: string;
};

type Mode = 'inbox' | 'broadcast';

const AUDIENCE_LABEL: Record<string, string> = {
  school_admins: 'School admins',
  all_staff: 'Admins + teachers',
  all_accounts: 'All accounts',
};

function extractError(body: unknown, fallback: string): string {
  if (!body || typeof body !== 'object') return fallback;
  const b = body as Record<string, unknown>;
  if (typeof b.message === 'string' && b.message.trim()) return b.message;
  if (b.message && typeof b.message === 'object') {
    const nested = b.message as Record<string, unknown>;
    if (typeof nested.message === 'string') return nested.message;
  }
  return fallback;
}

function shortTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function PlatformMessagingClient() {
  const params = useSearchParams();
  const presetTenant = params.get('tenantId') ?? '';

  const [mode, setMode] = useState<Mode>(presetTenant ? 'inbox' : 'inbox');
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [broadcasts, setBroadcasts] = useState<Broadcast[]>([]);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [activeThread, setActiveThread] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [composeOpen, setComposeOpen] = useState(Boolean(presetTenant));

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState('school_admins');
  const [broadcastTenantId, setBroadcastTenantId] = useState('');
  const [chatTenantId, setChatTenantId] = useState(presetTenant);
  const [subject, setSubject] = useState('');
  const [firstMessage, setFirstMessage] = useState('');
  const [compose, setCompose] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const tenantById = useMemo(() => {
    const map = new Map<string, Tenant>();
    for (const t of tenants) map.set(t.id, t);
    return map;
  }, [tenants]);

  const active = useMemo(
    () => threads.find((t) => t.id === activeThread) ?? null,
    [threads, activeThread],
  );

  async function refresh() {
    setLoading(true);
    try {
      const [t, b, th] = await Promise.all([
        browserApi('/platform/tenants', { method: 'GET', csrf: false }),
        browserApi('/platform/messaging/broadcasts', { method: 'GET', csrf: false }),
        browserApi('/platform/messaging/threads', { method: 'GET', csrf: false }),
      ]);
      if (t.ok) {
        const data = (await t.json()) as { tenants?: Tenant[] };
        setTenants(
          (data.tenants ?? []).filter((x) => String(x.lifecycle_state).toUpperCase() === 'ACTIVE'),
        );
      }
      if (b.ok) {
        const data = (await b.json()) as { broadcasts: Broadcast[] };
        setBroadcasts(data.broadcasts ?? []);
      }
      if (th.ok) {
        const data = (await th.json()) as { threads: Thread[] };
        setThreads(data.threads ?? []);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  useEffect(() => {
    if (!activeThread) {
      setMessages([]);
      return;
    }
    void browserApi(`/platform/messaging/threads/${activeThread}`, {
      method: 'GET',
      csrf: false,
    }).then(async (res) => {
      if (!res.ok) return;
      const data = (await res.json()) as { messages: Message[] };
      setMessages(data.messages ?? []);
    });
  }, [activeThread]);

  async function sendBroadcast(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const res = await browserApi('/platform/messaging/broadcasts', {
        method: 'POST',
        body: JSON.stringify({
          title,
          body,
          audience,
          ...(broadcastTenantId ? { tenantIds: [broadcastTenantId] } : {}),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        message?: string;
        note?: string;
        deliveries?: unknown[];
      } | null;
      if (!res.ok) {
        setError(extractError(data, 'Broadcast failed.'));
        return;
      }
      setOk(
        `Sent to ${data?.deliveries?.length ?? 0} school(s) · in-app only${
          data?.note ? ` · ${data.note}` : ''
        }`,
      );
      setTitle('');
      setBody('');
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function startChat(e: FormEvent) {
    e.preventDefault();
    if (!chatTenantId) {
      setError('Select a school to message.');
      return;
    }
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const res = await browserApi('/platform/messaging/threads', {
        method: 'POST',
        body: JSON.stringify({
          tenantId: chatTenantId,
          subject: subject.trim() || 'Platform support',
          firstMessage,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        thread?: Thread;
        message?: string;
      } | null;
      if (!res.ok || !data?.thread) {
        setError(extractError(data, 'Could not start conversation.'));
        return;
      }
      setSubject('');
      setFirstMessage('');
      setComposeOpen(false);
      setOk('Conversation started · school admins notified in-app.');
      await refresh();
      setActiveThread(data.thread.id);
      setMode('inbox');
    } finally {
      setBusy(false);
    }
  }

  async function reply(e: FormEvent) {
    e.preventDefault();
    if (!activeThread || !compose.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi(`/platform/messaging/threads/${activeThread}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body: compose }),
      });
      if (!res.ok) {
        setError('Reply failed.');
        return;
      }
      setCompose('');
      const detail = await browserApi(`/platform/messaging/threads/${activeThread}`, {
        method: 'GET',
        csrf: false,
      });
      if (detail.ok) {
        const data = (await detail.json()) as { messages: Message[] };
        setMessages(data.messages ?? []);
      }
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ms-mx-desk" data-hydrated="true">
      <section className="ms-cc-pulse" aria-label="Messaging snapshot">
        <div className="ms-cc-pulse-item">
          <span className="ms-cc-pulse-label">Active schools</span>
          <strong className="ms-cc-pulse-value">{loading ? '—' : tenants.length}</strong>
          <span className="ms-cc-pulse-note">Can receive notices</span>
        </div>
        <div className="ms-cc-pulse-item">
          <span className="ms-cc-pulse-label">Conversations</span>
          <strong className="ms-cc-pulse-value">{loading ? '—' : threads.length}</strong>
          <span className="ms-cc-pulse-note">With school admins</span>
        </div>
        <div className="ms-cc-pulse-item">
          <span className="ms-cc-pulse-label">Broadcasts</span>
          <strong className="ms-cc-pulse-value">{loading ? '—' : broadcasts.length}</strong>
          <span className="ms-cc-pulse-note">In-app channel</span>
        </div>
      </section>

      {(error || ok) && (
        <div className="ms-mx-alerts">
          {error ? <Alert tone="error">{error}</Alert> : null}
          {ok ? <Alert tone="info">{ok}</Alert> : null}
        </div>
      )}

      <div className="ms-mx-modes" role="tablist" aria-label="Messaging mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'inbox'}
          className="ms-mx-mode"
          data-active={mode === 'inbox'}
          onClick={() => setMode('inbox')}
        >
          Inbox
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'broadcast'}
          className="ms-mx-mode"
          data-active={mode === 'broadcast'}
          onClick={() => setMode('broadcast')}
        >
          Broadcast
        </button>
      </div>

      {mode === 'inbox' ? (
        <section className="ms-mx-shell" aria-label="Conversations">
          <aside className="ms-mx-rail">
            <div className="ms-mx-rail-head">
              <div>
                <h2>Threads</h2>
                <p>Operator ↔ school admin</p>
              </div>
              <button
                type="button"
                className="ms-mx-ghost"
                onClick={() => setComposeOpen((v) => !v)}
              >
                {composeOpen ? 'Close' : 'New'}
              </button>
            </div>

            {composeOpen ? (
              <form className="ms-mx-new" onSubmit={startChat}>
                <label className="ms-field">
                  <span className="ms-label">School</span>
                  <select
                    className="ms-input"
                    value={chatTenantId}
                    onChange={(ev) => setChatTenantId(ev.target.value)}
                    required
                  >
                    <option value="">Select school…</option>
                    {tenants.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.slug}
                      </option>
                    ))}
                  </select>
                </label>
                <TextField
                  id="mx-subject"
                  label="Subject"
                  value={subject}
                  onChange={(ev) => setSubject(ev.target.value)}
                  placeholder="Support follow-up"
                  required
                />
                <TextField
                  id="mx-first"
                  label="Message"
                  value={firstMessage}
                  onChange={(ev) => setFirstMessage(ev.target.value)}
                  placeholder="Write the first note…"
                  required
                />
                <Button type="submit" disabled={busy || !chatTenantId}>
                  {busy ? 'Starting…' : 'Start conversation'}
                </Button>
              </form>
            ) : null}

            <ul className="ms-mx-thread-list">
              {threads.map((t) => {
                const school = tenantById.get(t.tenantId);
                return (
                  <li key={t.id}>
                    <button
                      type="button"
                      className="ms-mx-thread"
                      data-active={activeThread === t.id}
                      onClick={() => {
                        setActiveThread(t.id);
                        setComposeOpen(false);
                      }}
                    >
                      <span className="ms-mx-thread-title">{t.subject}</span>
                      <span className="ms-mx-thread-meta">
                        {school?.slug ?? t.tenantId.slice(0, 8)}
                        <span aria-hidden="true"> · </span>
                        {shortTime(t.updatedAt)}
                      </span>
                    </button>
                  </li>
                );
              })}
              {!loading && threads.length === 0 ? (
                <li className="ms-mx-empty-inline">No conversations yet.</li>
              ) : null}
            </ul>
          </aside>

          <div className="ms-mx-pane">
            {active ? (
              <>
                <header className="ms-mx-pane-head">
                  <div>
                    <h2>{active.subject}</h2>
                    <p>
                      {tenantById.get(active.tenantId)?.slug ?? 'School'}
                      {tenantById.get(active.tenantId)?.primary_host
                        ? ` · ${tenantById.get(active.tenantId)!.primary_host}`
                        : ''}
                    </p>
                  </div>
                </header>
                <div className="ms-mx-stream" aria-live="polite">
                  {messages.map((m) => (
                    <article
                      key={m.id}
                      className="ms-mx-bubble"
                      data-mine={m.senderRealm === 'platform'}
                    >
                      <header>
                        <span>{m.senderRealm === 'platform' ? 'You' : 'School admin'}</span>
                        <time dateTime={m.createdAt}>{shortTime(m.createdAt)}</time>
                      </header>
                      <p>{m.body}</p>
                    </article>
                  ))}
                  {messages.length === 0 ? (
                    <p className="ms-mx-empty-inline">No messages in this thread yet.</p>
                  ) : null}
                </div>
                <form className="ms-mx-compose" onSubmit={reply}>
                  <label className="ms-mx-compose-field" htmlFor="mx-reply">
                    <span className="visually-hidden">Reply</span>
                    <textarea
                      id="mx-reply"
                      className="ms-mx-textarea"
                      rows={2}
                      value={compose}
                      onChange={(ev) => setCompose(ev.target.value)}
                      placeholder="Write a reply…"
                      required
                    />
                  </label>
                  <Button type="submit" disabled={busy || !compose.trim()}>
                    Send
                  </Button>
                </form>
              </>
            ) : (
              <div className="ms-mx-blank">
                <p className="ms-mx-blank-kicker">Inbox</p>
                <h2>Select a conversation</h2>
                <p>
                  Or start a new thread with a school admin. Notices stay in-app until a push vendor
                  is chosen.
                </p>
                <button type="button" className="ms-mx-ghost" onClick={() => setComposeOpen(true)}>
                  New conversation
                </button>
              </div>
            )}
          </div>
        </section>
      ) : (
        <section className="ms-mx-broadcast" aria-label="Broadcast">
          <div className="ms-mx-broadcast-main">
            <header className="ms-mx-section-head">
              <div>
                <h2>Send notice</h2>
                <p>Fan-out into school inboxes. One clear message — in-app only.</p>
              </div>
            </header>
            <form className="ms-mx-broadcast-form" onSubmit={sendBroadcast}>
              <TextField
                id="mx-bc-title"
                label="Title"
                value={title}
                onChange={(ev) => setTitle(ev.target.value)}
                placeholder="Maintenance window"
                required
              />
              <label className="ms-field" htmlFor="mx-bc-body">
                <span className="ms-label">Message</span>
                <textarea
                  id="mx-bc-body"
                  className="ms-mx-textarea ms-mx-textarea--tall"
                  rows={5}
                  value={body}
                  onChange={(ev) => setBody(ev.target.value)}
                  placeholder="What should schools know?"
                  required
                />
              </label>
              <div className="ms-mx-broadcast-grid">
                <label className="ms-field">
                  <span className="ms-label">Audience</span>
                  <select
                    className="ms-input"
                    value={audience}
                    onChange={(ev) => setAudience(ev.target.value)}
                  >
                    <option value="school_admins">School admins</option>
                    <option value="all_staff">Admins + teachers</option>
                    <option value="all_accounts">All school accounts</option>
                  </select>
                </label>
                <label className="ms-field">
                  <span className="ms-label">Target</span>
                  <select
                    className="ms-input"
                    value={broadcastTenantId}
                    onChange={(ev) => setBroadcastTenantId(ev.target.value)}
                  >
                    <option value="">All ACTIVE schools</option>
                    {tenants.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.slug}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="ms-mx-broadcast-foot">
                <p className="ms-mx-channel-note">Channel: in-app inbox · SMS / device push deferred</p>
                <Button type="submit" disabled={busy || !title.trim() || !body.trim()}>
                  {busy ? 'Sending…' : 'Send broadcast'}
                </Button>
              </div>
            </form>
          </div>

          <aside className="ms-mx-broadcast-side">
            <header className="ms-mx-section-head">
              <div>
                <h2>Recent</h2>
                <p>Latest platform notices</p>
              </div>
            </header>
            <ul className="ms-mx-recent">
              {broadcasts.slice(0, 10).map((b) => (
                <li key={b.id}>
                  <strong>{b.title}</strong>
                  <span>
                    {AUDIENCE_LABEL[b.audience] ?? b.audience}
                    <span aria-hidden="true"> · </span>
                    {shortTime(b.createdAt)}
                  </span>
                </li>
              ))}
              {!loading && broadcasts.length === 0 ? (
                <li className="ms-mx-empty-inline">No broadcasts yet.</li>
              ) : null}
            </ul>
          </aside>
        </section>
      )}
    </div>
  );
}
