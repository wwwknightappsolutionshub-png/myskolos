'use client';

import { useEffect, useState } from 'react';
import { Alert, Button } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type OutboxItem = {
  id: string;
  createdAt: string | null;
  purpose: string | null;
  title: string | null;
  href?: string | null;
  note?: string;
};

export function PushOutboxPanel() {
  const [items, setItems] = useState<OutboxItem[]>([]);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [detail, setDetail] = useState<OutboxItem | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    setError(null);
    try {
      const res = await browserApi('/platform/push-outbox', { method: 'GET', csrf: false });
      if (!res.ok) {
        setError('Unable to load the lab Web Push outbox.');
        return;
      }
      const data = (await res.json()) as { items?: OutboxItem[]; note?: string };
      setItems(data.items ?? []);
      setNote(data.note ?? '');
    } catch {
      setError('Unable to load the lab Web Push outbox.');
    } finally {
      setLoaded(true);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function openMessage(id: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi(`/platform/push-outbox/message?id=${encodeURIComponent(id)}`, {
        method: 'GET',
        csrf: false,
      });
      if (!res.ok) {
        setError('Unable to open that push outbox file.');
        return;
      }
      setDetail((await res.json()) as OutboxItem);
    } catch {
      setError('Unable to open that push outbox file.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ms-desk-panel" aria-labelledby="push-outbox-heading">
      <header className="ms-desk-panel-head">
        <div>
          <h2 id="push-outbox-heading">Lab Web Push outbox</h2>
          <p>
            Files written when the push adapter is outbox. This is not proof a phone showed an
            alert. Titles stay generic.
          </p>
        </div>
        <Button type="button" onClick={() => void load()} disabled={!loaded}>
          Refresh
        </Button>
      </header>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {note ? <Alert tone="info">{note}</Alert> : null}
      {!loaded ? <p>Loading…</p> : null}
      {loaded && items.length === 0 ? (
        <p>No Web Push outbox files yet. Set adapter to outbox and use a lab test-send.</p>
      ) : null}
      <ul className="ms-em-tpl-list">
        {items.map((item) => (
          <li key={item.id} className="ms-em-tpl-item">
            <div>
              <strong>{item.purpose ?? 'push'}</strong>
              <p>
                {item.title ?? 'generic'} · {item.createdAt ?? 'unknown time'}
              </p>
            </div>
            <Button type="button" disabled={busy} onClick={() => void openMessage(item.id)}>
              Open
            </Button>
          </li>
        ))}
      </ul>
      {detail ? (
        <pre className="ms-em-outbox-pre">{detail.href ?? detail.title ?? '(empty)'}</pre>
      ) : null}
    </section>
  );
}
