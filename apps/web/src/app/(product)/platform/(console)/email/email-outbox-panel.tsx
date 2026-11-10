'use client';

import { useEffect, useState } from 'react';
import { Alert, Button } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type OutboxItem = {
  id: string;
  createdAt: string | null;
  purpose: string | null;
  from: string | null;
  to: string | null;
  subject: string | null;
  text?: string | null;
  html?: string | null;
  note?: string;
};

export function EmailOutboxPanel() {
  const [items, setItems] = useState<OutboxItem[]>([]);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<OutboxItem | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    setError(null);
    try {
      const res = await browserApi('/platform/email-outbox', { method: 'GET', csrf: false });
      if (!res.ok) {
        setError('Unable to load the lab outbox.');
        return;
      }
      const data = (await res.json()) as { items?: OutboxItem[]; note?: string };
      setItems(data.items ?? []);
      setNote(data.note ?? '');
    } catch {
      setError('Unable to load the lab outbox.');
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
      const res = await browserApi(
        `/platform/email-outbox/message?id=${encodeURIComponent(id)}`,
        { method: 'GET', csrf: false },
      );
      if (!res.ok) {
        setError('Unable to open that outbox file.');
        return;
      }
      const data = (await res.json()) as OutboxItem;
      setOpenId(id);
      setDetail(data);
    } catch {
      setError('Unable to open that outbox file.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ms-em-outbox">
      {(error || note) && (
        <div className="ms-sg-alerts">
          {error ? <Alert tone="error">{error}</Alert> : null}
          {note ? <Alert tone="info">{note}</Alert> : null}
        </div>
      )}

      <header className="ms-em-templates-head">
        <div>
          <h2>Lab outbox</h2>
          <p>
            Files written when Delivery is set to outbox. Operators can find reset and invite
            messages here. This is not proof that a live mailbox received mail.
          </p>
        </div>
        <Button type="button" onClick={() => void load()} disabled={!loaded}>
          Refresh
        </Button>
      </header>

      {!loaded ? <p>Loading…</p> : null}
      {loaded && items.length === 0 ? (
        <p className="ms-em-help">No outbox files yet. Request a password reset after switching Delivery to outbox.</p>
      ) : null}

      <ul className="ms-em-tpl-list">
        {items.map((item) => (
          <li key={item.id} className="ms-em-tpl-item">
            <div>
              <strong>{item.subject || item.purpose || 'Message'}</strong>
              <p>
                {item.to ?? 'unknown recipient'} · {item.purpose ?? 'unspecified'} ·{' '}
                {item.createdAt ?? 'unknown time'}
              </p>
            </div>
            <Button type="button" disabled={busy} onClick={() => void openMessage(item.id)}>
              {openId === item.id ? 'Opened' : 'Open'}
            </Button>
          </li>
        ))}
      </ul>

      {detail ? (
        <section className="ms-em-outbox-detail" aria-labelledby="em-outbox-detail">
          <h3 id="em-outbox-detail">{detail.subject ?? 'Message body'}</h3>
          <p className="ms-em-help">
            From {detail.from ?? '—'} to {detail.to ?? '—'}. Lab only.
          </p>
          <pre className="ms-em-outbox-pre">{detail.text ?? '(no text body)'}</pre>
        </section>
      ) : null}
    </div>
  );
}
