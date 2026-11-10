'use client';

import { useEffect, useState } from 'react';
import { browserApi } from '@/lib/browser-api';

type LoanRequest = {
  id: string;
  studentName: string | null;
  title: string;
  comments: string;
  status: string;
  createdAt: string;
};

export function LibraryRequestsBoard() {
  const [rows, setRows] = useState<LoanRequest[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function load() {
    const res = await browserApi('/portal/library/requests', { method: 'GET', csrf: false });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message ?? 'Could not load loan requests.');
      return;
    }
    const body = (await res.json()) as { requests: LoanRequest[] };
    setRows(body.requests ?? []);
  }

  useEffect(() => {
    void load();
  }, []);

  async function decide(id: string, status: 'accepted' | 'declined' | 'closed') {
    setBusy(id + status);
    setError(null);
    const res = await browserApi(`/portal/library/requests/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    setBusy(null);
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setError(body.message ?? 'Could not update the request.');
      return;
    }
    await load();
  }

  return (
    <section className="ms-about-card ms-fam-card">
      <div className="ms-about-card-head">
        <h3>Loan requests</h3>
      </div>
      {error ? <p className="ms-child-form-err">{error}</p> : null}
      {rows.length === 0 ? (
        <p className="ms-about-empty">No guardian loan requests yet.</p>
      ) : (
        <div className="ms-fam-table-wrap">
          <table className="ms-fam-table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Title</th>
                <th>Comments</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.studentName || '—'}</td>
                  <td>{row.title}</td>
                  <td>{row.comments || '—'}</td>
                  <td>{row.status}</td>
                  <td className="ms-fam-actions">
                    {row.status === 'open' ? (
                      <>
                        <button
                          type="button"
                          className="ms-child-mini"
                          disabled={busy !== null}
                          onClick={() => void decide(row.id, 'accepted')}
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          className="ms-child-mini"
                          disabled={busy !== null}
                          onClick={() => void decide(row.id, 'declined')}
                        >
                          Decline
                        </button>
                      </>
                    ) : null}
                    {row.status !== 'closed' ? (
                      <button
                        type="button"
                        className="ms-child-mini"
                        disabled={busy !== null}
                        onClick={() => void decide(row.id, 'closed')}
                      >
                        Close
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
