'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Alert, Button } from '@myskolos/ui';
import { ccGet, ccPost } from '@/lib/platform-cc-api';

type RequestRow = {
  id: string;
  tenantId: string;
  schoolName: string;
  tenantSlug: string;
  submittedByEmail: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
  businessName: string;
  requestBank: string;
  requestAccountNumber: string;
  requestAccountName: string;
  financeContact: string;
  contactEmail: string;
  contactPhone: string;
  status: 'submitted' | 'acknowledged' | 'in_progress' | 'completed' | 'declined';
  operatorNotes: string | null;
  updatedAt: string;
};

const STATUSES: RequestRow['status'][] = [
  'submitted',
  'acknowledged',
  'in_progress',
  'completed',
  'declined',
];

export function PlatformPaymentSetupClient() {
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [statusPick, setStatusPick] = useState<Record<string, RequestRow['status']>>({});

  async function reload() {
    setLoading(true);
    setError(null);
    try {
      const data = await ccGet<{ requests: RequestRow[] }>('/payment-setup-requests');
      setRows(data.requests);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Load failed');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reload();
    // Initial load only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function act(e: FormEvent, row: RequestRow) {
    e.preventDefault();
    setBusyId(row.id);
    setError(null);
    try {
      await ccPost(`/payment-setup-requests/${row.id}/act`, {
        status: statusPick[row.id] ?? row.status,
        operatorNotes: notes[row.id] ?? '',
      });
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="ms-desk-panel">
      <header className="ms-desk-panel-head">
        <h2>Submitted school requests</h2>
        <p>GET /platform/cc/payment-setup-requests — tenant bank details for operator action</p>
      </header>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {loading ? <p className="ms-ov-quiet">Loading…</p> : null}
      {!loading && rows.length === 0 ? (
        <p className="ms-ov-quiet">No school payment setup requests yet.</p>
      ) : null}
      {rows.length > 0 ? (
        <div className="ms-plat-table-wrap">
          <table className="ms-plat-table">
            <thead>
              <tr>
                <th>School</th>
                <th>Transfer account</th>
                <th>Paystack settlement</th>
                <th>Contact</th>
                <th>Status</th>
                <th>Act</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <strong>{row.schoolName}</strong>
                    <div>{row.tenantSlug}</div>
                    <div>{row.submittedByEmail}</div>
                  </td>
                  <td>
                    {row.bankName}
                    <div>
                      {row.accountName} · {row.accountNumber}
                    </div>
                  </td>
                  <td>
                    {row.businessName}
                    <div>
                      {row.requestBank} · {row.requestAccountName} · {row.requestAccountNumber}
                    </div>
                  </td>
                  <td>
                    {row.financeContact}
                    <div>{row.contactEmail}</div>
                    <div>{row.contactPhone}</div>
                  </td>
                  <td>
                    <span className="ms-sg-status">{row.status}</span>
                  </td>
                  <td>
                    <form className="ms-paysetup-act" onSubmit={(e) => void act(e, row)}>
                      <select
                        value={statusPick[row.id] ?? row.status}
                        onChange={(e) =>
                          setStatusPick((prev) => ({
                            ...prev,
                            [row.id]: e.target.value as RequestRow['status'],
                          }))
                        }
                        disabled={busyId === row.id}
                      >
                        {STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                      <input
                        value={notes[row.id] ?? row.operatorNotes ?? ''}
                        onChange={(e) =>
                          setNotes((prev) => ({ ...prev, [row.id]: e.target.value }))
                        }
                        placeholder="Operator notes"
                        maxLength={2000}
                        disabled={busyId === row.id}
                      />
                      <Button type="submit" disabled={busyId === row.id}>
                        Save
                      </Button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
