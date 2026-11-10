'use client';

import { useEffect, useState } from 'react';
import { Alert, Button } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type OutboxItem = {
  id: string;
  createdAt: string | null;
  purpose: string | null;
  to: string | null;
  senderId: string | null;
  text?: string | null;
  note?: string;
};

export function SmsOutboxPanel() {
  const [items, setItems] = useState<OutboxItem[]>([]);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [detail, setDetail] = useState<OutboxItem | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    setError(null);
    try {
      const res = await browserApi('/platform/sms-outbox', { method: 'GET', csrf: false });
      if (!res.ok) {
        setError('Unable to load the lab SMS outbox.');
        return;
      }
      const data = (await res.json()) as { items?: OutboxItem[]; note?: string };
      setItems(data.items ?? []);
      setNote(data.note ?? '');
    } catch {
      setError('Unable to load the lab SMS outbox.');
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
      const res = await browserApi(`/platform/sms-outbox/message?id=${encodeURIComponent(id)}`, {
        method: 'GET',
        csrf: false,
      });
      if (!res.ok) {
        setError('Unable to open that SMS outbox file.');
        return;
      }
      setDetail((await res.json()) as OutboxItem);
    } catch {
      setError('Unable to open that SMS outbox file.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ms-desk-panel" aria-labelledby="sms-outbox-heading">
      <header className="ms-desk-panel-head">
        <div>
          <h2 id="sms-outbox-heading">Lab SMS outbox</h2>
          <p>
            Files written when the SMS adapter is outbox. This is not proof a phone received a
            message.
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
        <p>No SMS outbox files yet. Use adapter outbox and send a lab test or SOS.</p>
      ) : null}
      <ul className="ms-em-tpl-list">
        {items.map((item) => (
          <li key={item.id} className="ms-em-tpl-item">
            <div>
              <strong>{item.purpose ?? 'SMS'}</strong>
              <p>
                {item.to ?? 'unknown'} · {item.createdAt ?? 'unknown time'}
              </p>
            </div>
            <Button type="button" disabled={busy} onClick={() => void openMessage(item.id)}>
              Open
            </Button>
          </li>
        ))}
      </ul>
      {detail ? (
        <pre className="ms-em-outbox-pre">{detail.text ?? '(no text)'}</pre>
      ) : null}
    </section>
  );
}
