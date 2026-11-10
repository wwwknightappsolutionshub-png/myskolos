'use client';

import { useMemo, useState } from 'react';
import { Alert, Button, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { DashBoard, DashStats } from '@/components/dash/DashLayout';

type Line = {
  id: string;
  staffNumber: string;
  staffName: string;
  kind: string;
  code: string;
  description: string;
  amountKobo: number;
};

type Run = {
  id: string;
  runNumber: string;
  status: string;
  periodName: string;
  startsOn: string;
  endsOn: string;
  currency: string;
  calculationPolicyId: string;
  policyApproval: string;
  grossKobo: number;
  deductionKobo: number;
  netKobo: number;
  calculatedAt: string | null;
  lines: Line[];
};

function nairaLabel(kobo: number): string {
  const sign = kobo < 0 ? '-' : '';
  const abs = Math.abs(kobo);
  return `${sign}₦${Math.floor(abs / 100).toLocaleString()}.${String(abs % 100).padStart(2, '0')}`;
}

function formatIsoDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-');
  if (!y || !m || !d) return iso;
  const short = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${Number(d)} ${short[Number(m) - 1]} ${y}`;
}

function statusLabel(status: string): string {
  if (status === 'pending_approval') return 'Awaiting approval';
  if (status === 'transferred') return 'Transferred';
  if (status === 'approved') return 'Approved';
  if (status === 'draft') return 'Draft';
  return status.replaceAll('_', ' ');
}

function statusClass(status: string): string {
  if (status === 'transferred' || status === 'approved') return 'ms-sg-status ms-sg-status-ok';
  if (status === 'pending_approval' || status === 'draft') return 'ms-sg-status ms-sg-status-pending';
  return 'ms-sg-status';
}

export function PayrollRunClient({
  run: initial,
  auditEvents,
  entries = [],
  isAdmin,
}: {
  run: Run;
  auditEvents: Array<{ id: string; action: string; summary: string }>;
  entries?: Array<{ id: string; staffName: string; status: string }>;
  isAdmin: boolean;
}) {
  const [run, setRun] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [transferRef, setTransferRef] = useState('');

  const hasEntries = entries.length > 0;
  const grouped = useMemo(() => {
    const map = new Map<string, { name: string; number: string; lines: Line[] }>();
    for (const line of run.lines) {
      const key = line.staffNumber || line.id;
      const existing = map.get(key);
      if (existing) existing.lines.push(line);
      else map.set(key, { name: line.staffName, number: line.staffNumber, lines: [line] });
    }
    return [...map.values()];
  }, [run.lines]);

  async function calculate() {
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await browserApi(`/payroll/runs/${run.id}/calculate`, { method: 'POST' });
    const data = (await res.json()) as { code?: string; run?: Run };
    setBusy(false);
    if (!res.ok) {
      setError(data.code ?? 'Unable to calculate draft');
      return;
    }
    if (data.run) setRun(data.run);
    setMessage('Payroll calculated with statutory PAYE on taxable earnings.');
  }

  async function finalize() {
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await browserApi(`/payroll/runs/${run.id}/finalize`, { method: 'POST' });
    const data = (await res.json()) as { code?: string; run?: Run };
    setBusy(false);
    if (!res.ok) {
      setError(data.code ?? 'Unable to submit or approve');
      return;
    }
    if (data.run) setRun(data.run);
    setMessage(
      data.run?.status === 'approved'
        ? 'Payroll approved.'
        : 'Submitted for approval. A different administrator must approve.',
    );
  }

  async function transfer() {
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await browserApi(`/payroll/runs/${run.id}/pay`, {
      method: 'POST',
      body: JSON.stringify({ transferReference: transferRef }),
    });
    const data = (await res.json()) as { code?: string; run?: Run };
    setBusy(false);
    if (!res.ok) {
      setError(data.code ?? 'Unable to mark transferred');
      return;
    }
    if (data.run) setRun(data.run);
    setMessage('Marked transferred with the bank reference (offline confirmation).');
  }

  return (
    <div className="ms-mod ms-pay" data-hydrated="true">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="info">{message}</Alert> : null}

      <div className="ms-pay-run-meta">
        <span className={statusClass(run.status)}>{statusLabel(run.status)}</span>
        <span>
          {run.periodName} · {formatIsoDate(run.startsOn)}–{formatIsoDate(run.endsOn)} · {run.currency}
        </span>
      </div>

      <DashStats
        label="Payroll totals"
        items={[
          { label: 'Gross', value: nairaLabel(run.grossKobo), textValue: true },
          { label: 'Deductions', value: nairaLabel(run.deductionKobo), textValue: true },
          { label: 'Net', value: nairaLabel(run.netKobo), textValue: true },
          {
            label: 'Policy',
            value: run.calculationPolicyId.replace('myskolos.', ''),
            note: run.policyApproval.replaceAll('_', ' '),
            textValue: true,
          },
        ]}
      />

      <DashBoard
        title="Transfer"
        subtitle="Journal posts to Accounts Hub only after an approved run is marked transferred"
      >
        {!hasEntries ? (
          <div className="ms-pay-actions">
            <Button type="button" onClick={() => void calculate()} disabled={busy || run.status !== 'draft'}>
              Calculate (includes statutory PAYE)
            </Button>
            <Button
              type="button"
              variant={run.status === 'pending_approval' ? 'primary' : 'secondary'}
              onClick={() => void finalize()}
              disabled={busy || (run.status !== 'draft' && run.status !== 'pending_approval')}
            >
              {run.status === 'pending_approval' ? 'Approve (different admin)' : 'Submit for approval'}
            </Button>
          </div>
        ) : (
          <p className="ms-pay-rail-empty">
            Staff rows are approved or declined on the payroll register. Use the bank reference
            below after every waiting entry is approved.
          </p>
        )}
        {run.status === 'approved' || run.status === 'transferred' || run.lines.length > 0 ? (
          <p className="ms-pay-rail-empty">
            <a href={`/api/v1/payroll/runs/${run.id}/bank-export.csv`}>
              Download bank export CSV
            </a>
            {' — '}offline payout file. Live Paystack payout is a separate action on this rail.
          </p>
        ) : null}
        {run.status === 'approved' && isAdmin ? (
          <form
            className="ms-pay-transfer"
            onSubmit={(e) => {
              e.preventDefault();
              void transfer();
            }}
          >
            <TextField
              id="transfer-reference"
              label="Bank / NIBSS reference"
              value={transferRef}
              onChange={(e) => setTransferRef(e.target.value)}
              placeholder="Teller or transfer ref"
            />
            <Button type="submit" disabled={busy || transferRef.trim().length < 3}>
              Mark transferred
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => {
                void (async () => {
                  setBusy(true);
                  setError(null);
                  const res = await browserApi(`/payroll/runs/${run.id}/paystack-payout`, {
                    method: 'POST',
                  });
                  const data = (await res.json()) as { code?: string; message?: string };
                  setBusy(false);
                  if (!res.ok) {
                    setError(data.message ?? data.code ?? 'Paystack payout was not started');
                    return;
                  }
                  setMessage(
                    'Paystack payroll payout initialized. Transfer completes after a signed transfer.success webhook.',
                  );
                })();
              }}
            >
              Pay via Paystack
            </Button>
          </form>
        ) : null}
        {run.status === 'transferred' ? (
          <p className="ms-pay-rail-empty">This run is closed. Transfer is an offline confirmation, not a live payout.</p>
        ) : null}
      </DashBoard>

      <DashBoard title="Lines" subtitle="Eligible active staff with configured items">
        {run.lines.length === 0 ? (
          <div className="ms-pay-empty">
            <strong>No lines yet</strong>
            <p>Calculate the draft to snapshot earnings, deductions and statutory PAYE.</p>
          </div>
        ) : (
          <div className="ms-pay-staff-groups">
            {grouped.map((group) => (
              <section key={group.number || group.name} className="ms-pay-staff">
                <header>
                  <strong>{group.name}</strong>
                  <span>{group.number}</span>
                </header>
                <div className="ms-plat-table-wrap">
                  <table className="ms-plat-table">
                    <thead>
                      <tr>
                        <th scope="col">Kind</th>
                        <th scope="col">Item</th>
                        <th scope="col">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.lines.map((line) => (
                        <tr key={line.id}>
                          <td>
                            <span
                              className={
                                line.kind === 'deduction'
                                  ? 'ms-sg-status ms-sg-status-pending'
                                  : 'ms-sg-status'
                              }
                            >
                              {line.kind}
                            </span>
                          </td>
                          <td>
                            {line.code} · {line.description}
                          </td>
                          <td className="ms-pay-money">{nairaLabel(line.amountKobo)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
          </div>
        )}
      </DashBoard>

      <DashBoard title="Audit" subtitle="School-local events for this run">
        {auditEvents.length === 0 ? (
          <p className="ms-pay-rail-empty">No audit events for this run yet.</p>
        ) : (
          <ol className="ms-pay-audit">
            {auditEvents.map((ev) => (
              <li key={ev.id}>
                <strong>{ev.action.replaceAll('.', ' · ')}</strong>
                <span>{ev.summary}</span>
              </li>
            ))}
          </ol>
        )}
      </DashBoard>
    </div>
  );
}
