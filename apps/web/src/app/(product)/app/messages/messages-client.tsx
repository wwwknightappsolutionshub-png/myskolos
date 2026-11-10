'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Alert, Button, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Thread = {
  id: string;
  subject: string;
  threadKind: string;
  participantIds: string[];
  lastMessagePreview: string | null;
  updatedAt: string;
};

type Message = {
  id: string;
  senderAccountId: string;
  body: string;
  createdAt: string;
};

type PlatformThread = {
  id: string;
  tenantId: string;
  subject: string;
  updatedAt: string;
};

type Destination = {
  key: string;
  label: string;
  kind: 'office' | 'account';
  accountId: string | null;
  roleLabel: string;
};

export function MessagesClient({
  roles,
  accountId,
}: {
  roles: string[];
  accountId: string;
}) {
  const params = useSearchParams();
  const isAdmin = roles.includes('school_admin');
  const [threads, setThreads] = useState<Thread[]>([]);
  const [platformThreads, setPlatformThreads] = useState<PlatformThread[]>([]);
  const [activeId, setActiveId] = useState<string | null>(params.get('thread'));
  const [platformActiveId, setPlatformActiveId] = useState<string | null>(
    params.get('platformThread'),
  );
  const [messages, setMessages] = useState<Message[]>([]);
  const [platformMessages, setPlatformMessages] = useState<
    Array<{ id: string; senderRealm: string; body: string; createdAt: string }>
  >([]);
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [subject, setSubject] = useState('');
  const [destinationKey, setDestinationKey] = useState('');
  const [compose, setCompose] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeId) ?? null,
    [threads, activeId],
  );

  async function refreshThreads() {
    const res = await browserApi('/messaging/threads', { method: 'GET', csrf: false });
    if (!res.ok) {
      setError('Unable to load chats.');
      return;
    }
    const data = (await res.json()) as { threads: Thread[] };
    setThreads(data.threads ?? []);
  }

  async function refreshPlatform() {
    if (!isAdmin) return;
    const res = await browserApi('/messaging/platform-threads', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as { threads: PlatformThread[] };
    setPlatformThreads(data.threads ?? []);
  }

  useEffect(() => {
    void refreshThreads();
    void refreshPlatform();
    void browserApi('/messaging/directory', { method: 'GET', csrf: false }).then(async (res) => {
      if (!res.ok) return;
      const data = (await res.json()) as { destinations: Destination[] };
      setDestinations(data.destinations ?? []);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount load
  }, []);

  useEffect(() => {
    if (!activeId) {
      setMessages([]);
      return;
    }
    void browserApi(`/messaging/threads/${activeId}`, { method: 'GET', csrf: false }).then(
      async (res) => {
        if (!res.ok) {
          setError('Unable to open chat.');
          return;
        }
        const data = (await res.json()) as { messages: Message[] };
        setMessages(data.messages ?? []);
      },
    );
  }, [activeId]);

  useEffect(() => {
    if (!platformActiveId || !isAdmin) {
      setPlatformMessages([]);
      return;
    }
    void browserApi(`/messaging/platform-threads/${platformActiveId}`, {
      method: 'GET',
      csrf: false,
    }).then(async (res) => {
      if (!res.ok) return;
      const data = (await res.json()) as {
        messages: Array<{ id: string; senderRealm: string; body: string; createdAt: string }>;
      };
      setPlatformMessages(data.messages ?? []);
    });
  }, [platformActiveId, isAdmin]);

  async function startChat(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const chosen = destinations.find((d) => d.key === destinationKey);
      if (!chosen) {
        setError('Choose who to write to.');
        return;
      }
      const res = await browserApi('/messaging/threads', {
        method: 'POST',
        body: JSON.stringify(
          chosen.kind === 'office'
            ? { subject: subject.trim() || 'School office', destination: 'office' }
            : {
                subject: subject.trim() || 'Chat',
                destination: 'account',
                peerAccountId: chosen.accountId,
              },
        ),
      });
      const data = (await res.json()) as { thread?: Thread; message?: string; code?: string };
      if (!res.ok || !data.thread) {
        setError(data.message || data.code || 'Could not start chat.');
        return;
      }
      setSubject('');
      setDestinationKey('');
      await refreshThreads();
      setActiveId(data.thread.id);
      setPlatformActiveId(null);
    } finally {
      setBusy(false);
    }
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!activeId || !compose.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi(`/messaging/threads/${activeId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body: compose }),
      });
      if (!res.ok) {
        setError('Message not sent.');
        return;
      }
      setCompose('');
      const detail = await browserApi(`/messaging/threads/${activeId}`, {
        method: 'GET',
        csrf: false,
      });
      if (detail.ok) {
        const data = (await detail.json()) as { messages: Message[] };
        setMessages(data.messages ?? []);
      }
      await refreshThreads();
    } finally {
      setBusy(false);
    }
  }

  async function sendPlatform(e: FormEvent) {
    e.preventDefault();
    if (!platformActiveId || !compose.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi(`/messaging/platform-threads/${platformActiveId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body: compose }),
      });
      if (!res.ok) {
        setError('Platform reply not sent.');
        return;
      }
      setCompose('');
      const detail = await browserApi(`/messaging/platform-threads/${platformActiveId}`, {
        method: 'GET',
        csrf: false,
      });
      if (detail.ok) {
        const data = (await detail.json()) as {
          messages: Array<{ id: string; senderRealm: string; body: string; createdAt: string }>;
        };
        setPlatformMessages(data.messages ?? []);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-hydrated="true" className="ms-msg-layout">
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="ms-msg-grid">
        <aside className="ms-msg-rail">
          <h2>School chats</h2>
          <ul className="ms-msg-list">
            {threads.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  className={activeId === t.id ? 'is-active' : undefined}
                  onClick={() => {
                    setActiveId(t.id);
                    setPlatformActiveId(null);
                  }}
                >
                  <strong>{t.subject}</strong>
                  <span>{t.lastMessagePreview || 'No messages yet'}</span>
                </button>
              </li>
            ))}
            {threads.length === 0 ? <li className="ms-msg-empty">No school chats yet.</li> : null}
          </ul>
          {isAdmin ? (
            <>
              <h2>Platform support</h2>
              <ul className="ms-msg-list">
                {platformThreads.map((t) => (
                  <li key={t.id}>
                    <button
                      type="button"
                      className={platformActiveId === t.id ? 'is-active' : undefined}
                      onClick={() => {
                        setPlatformActiveId(t.id);
                        setActiveId(null);
                      }}
                    >
                      <strong>{t.subject}</strong>
                      <span>MySkolOS platform</span>
                    </button>
                  </li>
                ))}
                {platformThreads.length === 0 ? (
                  <li className="ms-msg-empty">No platform threads yet.</li>
                ) : null}
              </ul>
            </>
          ) : null}
          <form className="ms-msg-start" onSubmit={startChat}>
            <h2>Start chat</h2>
            <TextField
              id="msg-subject"
              label="Subject"
              value={subject}
              onChange={(ev) => setSubject(ev.target.value)}
              placeholder="Quick question"
            />
            <label className="ms-field">
              <span className="ms-label">With</span>
              <select
                className="ms-input"
                value={destinationKey}
                onChange={(ev) => setDestinationKey(ev.target.value)}
                required
              >
                <option value="">Select who you can write to…</option>
                {destinations.map((d) => (
                  <option key={d.key} value={d.key}>
                    {d.label} ({d.roleLabel})
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit" disabled={busy || !destinationKey}>
              Start
            </Button>
          </form>
        </aside>
        <section className="ms-msg-pane">
          {activeThread ? (
            <>
              <header>
                <h2>{activeThread.subject}</h2>
                <p>School-local thread · in-app only</p>
              </header>
              <div className="ms-msg-stream">
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={
                      m.senderAccountId === accountId ? 'ms-msg-bubble mine' : 'ms-msg-bubble'
                    }
                  >
                    <p>{m.body}</p>
                    <time>{new Date(m.createdAt).toLocaleString()}</time>
                  </div>
                ))}
              </div>
              <form onSubmit={send} className="ms-msg-compose">
                <TextField
                  id="msg-compose"
                  label="Message"
                  value={compose}
                  onChange={(ev) => setCompose(ev.target.value)}
                  required
                />
                <Button type="submit" disabled={busy || !compose.trim()}>
                  Send
                </Button>
              </form>
            </>
          ) : platformActiveId ? (
            <>
              <header>
                <h2>
                  {platformThreads.find((t) => t.id === platformActiveId)?.subject ||
                    'Platform thread'}
                </h2>
                <p>Operator ↔ school admin · control-plane thread</p>
              </header>
              <div className="ms-msg-stream">
                {platformMessages.map((m) => (
                  <div
                    key={m.id}
                    className={
                      m.senderRealm === 'school' ? 'ms-msg-bubble mine' : 'ms-msg-bubble'
                    }
                  >
                    <p>
                      <em>{m.senderRealm}</em> · {m.body}
                    </p>
                    <time>{new Date(m.createdAt).toLocaleString()}</time>
                  </div>
                ))}
              </div>
              <form onSubmit={sendPlatform} className="ms-msg-compose">
                <TextField
                  id="msg-compose-platform"
                  label="Reply to platform"
                  value={compose}
                  onChange={(ev) => setCompose(ev.target.value)}
                  required
                />
                <Button type="submit" disabled={busy || !compose.trim()}>
                  Send
                </Button>
              </form>
            </>
          ) : (
            <p className="ms-msg-empty">Select a thread or start a new school chat.</p>
          )}
        </section>
      </div>
    </div>
  );
}
