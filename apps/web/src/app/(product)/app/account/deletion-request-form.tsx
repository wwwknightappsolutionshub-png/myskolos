'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Alert, SelectMenu } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Kind = 'own_login' | 'linked_child' | 'staff_record';
type Row = { id: string; requestKind: Kind; subjectNote: string; status: string; createdAt: string };

export function DeletionRequestForm({ canRequestChild }: { canRequestChild: boolean }) {
  const [kind, setKind] = useState<Kind>('own_login');
  const [note, setNote] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const res = await browserApi('/account/deletion-requests', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as { requests: Row[] };
    setRows(data.requests);
  }

  useEffect(() => {
    void load();
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setOk(null);
    const res = await browserApi('/account/deletion-requests', {
      method: 'POST',
      csrf: true,
      body: JSON.stringify({ requestKind: kind, subjectNote: note }),
    });
    setBusy(false);
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
      setError(data.message ?? data.code ?? 'Could not send the request');
      return;
    }
    setNote('');
    setOk('Request recorded for review. Nothing is deleted automatically.');
    void load();
  }

  return (
    <section className="ms-led-board ms-account-panel" aria-labelledby="acct-deletion-title">
      <header className="ms-led-board-head">
        <div>
          <h3 id="acct-deletion-title">Ask for a deletion review</h3>
          <p className="ms-led-meta">
            Sends a request to the school administrator. Nothing is erased from this screen.
          </p>
        </div>
        {rows.length > 0 ? (
          <span className="ms-coa-register-count">{rows.length} on file</span>
        ) : null}
      </header>
      <div className="ms-led-dock-form ms-account-form">
        {error ? <Alert tone="error">{error}</Alert> : null}
        {ok ? <Alert tone="info">{ok}</Alert> : null}
        <form className="ms-account-deletion-form" onSubmit={(e) => void submit(e)}>
          <label className="ms-label" htmlFor="del-kind">
            What this covers
            <SelectMenu
              id="del-kind"
              className="ms-input"
              value={kind}
              disabled={busy}
              onChange={(v) => setKind(v as Kind)}
              options={[
                { value: 'own_login', label: 'My login at this school' },
                ...(canRequestChild
                  ? [{ value: 'linked_child', label: 'A linked child record (review only)' }]
                  : []),
                { value: 'staff_record', label: 'My staff directory row' },
              ]}
            />
          </label>
          <label className="ms-label" htmlFor="del-note">
            Why you are asking
            <textarea
              id="del-note"
              className="ms-input"
              required
              minLength={8}
              maxLength={400}
              value={note}
              disabled={busy}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <button type="submit" className="ms-led-primary ms-account-submit" disabled={busy}>
            {busy ? 'Sending…' : 'Send for review'}
          </button>
        </form>
        {rows.length === 0 ? (
          <p className="ms-led-meta">You have not sent a request at this school yet.</p>
        ) : (
          <ul className="ms-ov-grant-feed ms-account-deletion-feed">
            {rows.map((r) => (
              <li key={r.id}>
                <strong>{r.requestKind}</strong> — {r.status}
                <span> {r.subjectNote}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
