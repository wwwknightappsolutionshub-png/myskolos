'use client';

import { useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { CtrlCard } from '../ctrl-kit';

type Row = {
  id: string;
  requesterAccountId: string;
  requestKind: string;
  subjectNote: string;
  status: string;
  createdAt: string;
};

export function DeletionRequestsClient({ initial }: { initial: Row[] }) {
  const [rows, setRows] = useState(initial);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function refresh() {
    const res = await browserApi('/school/control-centre/deletion-requests', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as { requests: Row[] };
    setRows(data.requests);
  }

  async function decide(id: string, decision: 'recorded' | 'declined') {
    setBusy(true);
    setError(null);
    const res = await browserApi(`/school/control-centre/deletion-requests/${id}`, {
      method: 'PATCH',
      csrf: true,
      body: JSON.stringify({ decision, reviewNote: note }),
    });
    setBusy(false);
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
      setError(data.message ?? data.code ?? 'Review failed');
      return;
    }
    setNote('');
    void refresh();
  }

  if (rows.length === 0) {
    return (
      <CtrlCard>
        <p className="ms-ccpg-muted">
          No deletion requests are waiting. When someone asks from My account, the request appears
          here. Staff must not purge records from this screen until retention rules are recorded
          (OD-33).
        </p>
      </CtrlCard>
    );
  }

  return (
    <>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <CtrlCard>
        <div className="ms-plat-table-wrap">
          <table className="ms-plat-table">
            <thead>
              <tr>
                <th scope="col">Kind</th>
                <th scope="col">Note</th>
                <th scope="col">Status</th>
                <th scope="col">Review</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.requestKind}</td>
                  <td>{r.subjectNote}</td>
                  <td>{r.status}</td>
                  <td>
                    {r.status === 'pending' ? (
                      <form
                        className="ms-staff-form"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void decide(r.id, 'recorded');
                        }}
                      >
                        <label className="ms-label" htmlFor={`note-${r.id}`}>
                          Review note
                          <input
                            id={`note-${r.id}`}
                            className="ms-input"
                            value={note}
                            minLength={3}
                            required
                            disabled={busy}
                            onChange={(e) => setNote(e.target.value)}
                          />
                        </label>
                        <button type="submit" className="ms-cc-page-btn" disabled={busy}>
                          Record (no erase)
                        </button>
                        <button
                          type="button"
                          className="ms-cc-page-btn"
                          disabled={busy}
                          onClick={() => void decide(r.id, 'declined')}
                        >
                          Decline
                        </button>
                      </form>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CtrlCard>
    </>
  );
}
