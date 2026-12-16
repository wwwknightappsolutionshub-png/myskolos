'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Alert, TextField, SelectMenu } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Period = { id: string; name: string; startsOn: string; endsOn: string };
type Run = {
  id: string;
  runNumber: string;
  status: string;
  periodName: string;
  netKobo: number;
  calculatedAt: string | null;
};
type Entry = {
  id: string;
  payrollRunId: string;
  runNumber: string;
  runStatus: string;
  periodName: string;
  staffId: string;
  staffNumber: string;
  staffName: string;
  status: string;
  comments: string | null;
  grossKobo: number;
  deductionKobo: number;
  netKobo: number;
  submittedBy: string | null;
  submittedAt: string | null;
};
type PayslipLine = {
  kind: string;
  code: string;
  description: string;
  amountKobo: number;
};
type DisputeMessage = {
  id: string;
  authorAccountId: string;
  authorName: string;
  body: string;
  createdAt: string;
};
type Dispute = {
  id: string;
  ticketNumber: string;
  payrollEntryId: string;
  staffName: string;
  staffNumber: string;
  runNumber: string;
  periodName: string;
  lineCode: string | null;
  reason: string;
  status: string;
  createdAt: string;
  messages: DisputeMessage[];
};
type Advance = {
  id: string;
  ticketNumber: string;
  staffName: string;
  amountKobo: number;
  reason: string;
  status: string;
};
type StaffHit = { id: string; staffNumber: string; name: string; jobTitle: string | null };
type KpiTab = 'periods' | 'draft' | 'pending_approval' | 'transferred';

function nairaLabel(kobo: number): string {
  const sign = kobo < 0 ? '-' : '';
  const abs = Math.abs(kobo);
  return `${sign}₦${Math.floor(abs / 100).toLocaleString()}.${String(abs % 100).padStart(2, '0')}`;
}

function nairaToKobo(raw: string): number | null {
  const t = raw.trim();
  if (!t) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [whole, frac = ''] = t.split('.');
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2));
}

function statusLabel(status: string): string {
  if (status === 'pending_approval') return 'Awaiting approval';
  if (status === 'transferred') return 'Transferred';
  if (status === 'approved') return 'Approved';
  if (status === 'declined') return 'Declined';
  if (status === 'draft') return 'Draft';
  return status.replaceAll('_', ' ');
}

function DisputeThread({
  ticket,
  accountId,
  draft,
  busy,
  onDraft,
  onSend,
}: {
  ticket: Dispute;
  accountId: string;
  draft: string;
  busy: boolean;
  onDraft: (value: string) => void;
  onSend: () => void;
}) {
  const open = ticket.status === 'open';
  return (
    <div className="ms-pay-thread">
      <p className="ms-pay-thread-open">{ticket.reason}</p>
      <ol className="ms-pay-thread-list">
        {(ticket.messages ?? []).map((msg) => (
          <li key={msg.id} data-mine={msg.authorAccountId === accountId ? 'yes' : 'no'}>
            <strong>{msg.authorAccountId === accountId ? 'You' : msg.authorName}</strong>
            <span>{new Date(msg.createdAt).toLocaleString('en-GB')}</span>
            <p>{msg.body}</p>
          </li>
        ))}
      </ol>
      {open ? (
        <div className="ms-pay-thread-compose">
          <label htmlFor={`dispute-reply-${ticket.id}`}>Reply</label>
          <textarea
            id={`dispute-reply-${ticket.id}`}
            className="ms-input"
            rows={3}
            maxLength={800}
            value={draft}
            onChange={(e) => onDraft(e.target.value)}
            placeholder="Write a reply on this open ticket"
          />
          <button type="button" className="ms-led-primary" disabled={busy} onClick={onSend}>
            {busy ? 'Sending…' : 'Send reply'}
          </button>
        </div>
      ) : (
        <p className="ms-led-meta">This ticket is closed.</p>
      )}
    </div>
  );
}

function statusClass(status: string): string {
  if (status === 'transferred' || status === 'approved') return 'ms-sg-status ms-sg-status-ok';
  if (status === 'pending_approval' || status === 'draft') return 'ms-sg-status ms-sg-status-pending';
  if (status === 'declined') return 'ms-sg-status ms-sg-status-warn';
  return 'ms-sg-status';
}

function formatDos(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB');
}

function currentMonthValue(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function StaffSuggest({
  value,
  onChange,
  disabled,
}: {
  value: StaffHit | null;
  onChange: (staff: StaffHit | null) => void;
  disabled: boolean;
}) {
  const [q, setQ] = useState(value ? `${value.name} · ${value.staffNumber}` : '');
  const [hits, setHits] = useState<StaffHit[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setQ(value ? `${value.name} · ${value.staffNumber}` : '');
  }, [value]);

  useEffect(() => {
    const term = q.trim();
    if (value && term === `${value.name} · ${value.staffNumber}`) {
      setHits([]);
      return;
    }
    if (term.length < 1) {
      setHits([]);
      return;
    }
    const handle = window.setTimeout(() => {
      void (async () => {
        const res = await browserApi(`/payroll/staff?q=${encodeURIComponent(term)}`, {
          method: 'GET',
          csrf: false,
        });
        if (!res.ok) {
          setHits([]);
          return;
        }
        const data = (await res.json()) as { staff?: StaffHit[] };
        setHits(data.staff ?? []);
        setOpen(true);
      })();
    }, 250);
    return () => window.clearTimeout(handle);
  }, [q, value]);

  return (
    <div className="ms-led-student-pick ms-led-student-pick--wide">
      <label htmlFor="pay-staff">Staff</label>
      <div className="ms-led-student-search">
        <svg className="ms-led-student-search-icon" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
          <path
            d="M16.2 16.2L21 21"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
        <input
          id="pay-staff"
          className="ms-input"
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open && hits.length > 0}
          aria-controls="pay-staff-list"
          placeholder="Name or staff number"
          autoComplete="off"
          disabled={disabled}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            onChange(null);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
        />
      </div>
      {open && hits.length > 0 ? (
        <ul id="pay-staff-list" role="listbox" className="ms-led-suggest">
          {hits.map((hit) => (
            <li key={hit.id}>
              <button
                type="button"
                role="option"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(hit);
                  setQ(`${hit.name} · ${hit.staffNumber}`);
                  setOpen(false);
                }}
              >
                <strong>{hit.name}</strong>
                <span>
                  {hit.staffNumber}
                  {hit.jobTitle ? ` · ${hit.jobTitle}` : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function PayrollClient({
  accountId,
  canOperate,
  isAdmin,
  periods: initialPeriods,
  runs: initialRuns,
  entries: initialEntries,
  disputes: initialDisputes,
  advances: initialAdvances,
}: {
  accountId: string;
  canOperate: boolean;
  isAdmin: boolean;
  periods: Period[];
  runs: Run[];
  entries: Entry[];
  disputes: Dispute[];
  advances: Advance[];
}) {
  const [periods, setPeriods] = useState(initialPeriods);
  const [runs, setRuns] = useState(initialRuns);
  const [entries, setEntries] = useState(initialEntries);
  const [tab, setTab] = useState<KpiTab>('periods');
  const [modalOpen, setModalOpen] = useState(false);
  const [periodMonth, setPeriodMonth] = useState(currentMonthValue);
  const [staff, setStaff] = useState<StaffHit | null>(null);
  const [gross, setGross] = useState('');
  const [deductions, setDeductions] = useState<Array<{ amount: string; description: string }>>([
    { amount: '', description: '' },
  ]);
  const [comments, setComments] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [disputes, setDisputes] = useState(initialDisputes);
  const [preview, setPreview] = useState<{
    entry: Entry;
    lines: PayslipLine[];
    disputes: Dispute[];
  } | null>(null);
  const [disputeReason, setDisputeReason] = useState('');
  const [disputeLine, setDisputeLine] = useState('');
  const [replyDraft, setReplyDraft] = useState<Record<string, string>>({});
  const [advances, setAdvances] = useState(initialAdvances);
  const [advanceAmount, setAdvanceAmount] = useState('');
  const [advanceReason, setAdvanceReason] = useState('');

  const kpis = useMemo(
    () => [
      {
        id: 'periods' as const,
        label: 'Periods',
        value: String(periods.length),
        note: 'All entries',
        tone: 'navy',
      },
      {
        id: 'draft' as const,
        label: 'Drafts',
        value: String(runs.filter((r) => r.status === 'draft').length),
        note: 'Open drafts',
        tone: 'blue',
      },
      {
        id: 'pending_approval' as const,
        label: 'Awaiting approval',
        value: String(entries.filter((e) => e.status === 'pending_approval').length),
        note: entries.some((e) => e.status === 'pending_approval') ? 'Needs owner/admin' : 'None waiting',
        tone: 'amber',
      },
      {
        id: 'transferred' as const,
        label: 'Transferred',
        value: String(entries.filter((e) => e.runStatus === 'transferred').length),
        note: 'Bank reference recorded',
        tone: 'teal',
      },
    ],
    [periods, runs, entries],
  );

  const visible = useMemo(() => {
    if (tab === 'draft') return entries.filter((e) => e.runStatus === 'draft');
    if (tab === 'pending_approval') return entries.filter((e) => e.status === 'pending_approval');
    if (tab === 'transferred') return entries.filter((e) => e.runStatus === 'transferred');
    return entries;
  }, [entries, tab]);

  async function refresh() {
    const [p, r, e, d, a] = await Promise.all([
      canOperate
        ? browserApi('/payroll/periods', { method: 'GET', csrf: false })
        : Promise.resolve(null),
      canOperate
        ? browserApi('/payroll/runs', { method: 'GET', csrf: false })
        : Promise.resolve(null),
      browserApi('/payroll/entries', { method: 'GET', csrf: false }),
      browserApi('/payroll/disputes', { method: 'GET', csrf: false }),
      browserApi('/payroll/advances', { method: 'GET', csrf: false }),
    ]);
    if (p?.ok) {
      const data = (await p.json()) as { periods: Period[] };
      setPeriods(data.periods);
    }
    if (r?.ok) {
      const data = (await r.json()) as { runs: Run[] };
      setRuns(data.runs);
    }
    if (e.ok) {
      const data = (await e.json()) as { entries: Entry[] };
      setEntries(data.entries);
    }
    if (d.ok) {
      const data = (await d.json()) as { disputes: Dispute[] };
      setDisputes(data.disputes);
    }
    if (a.ok) {
      const data = (await a.json()) as { advances: Advance[] };
      setAdvances(data.advances);
    }
  }

  function resetModal() {
    setPeriodMonth(currentMonthValue());
    setStaff(null);
    setGross('');
    setDeductions([{ amount: '', description: '' }]);
    setComments('');
  }

  async function onCreate(ev: FormEvent) {
    ev.preventDefault();
    if (!canOperate || !staff) {
      setError('Select a staff member from the suggestions.');
      return;
    }
    const grossKobo = nairaToKobo(gross);
    if (grossKobo == null || grossKobo <= 0) {
      setError('Gross salary must be a number, for example 50000.');
      return;
    }
    const deductionRows: Array<{ amountKobo: number; description: string }> = [];
    for (const row of deductions) {
      const amountRaw = row.amount.trim();
      const description = row.description.trim();
      if (!amountRaw && !description) continue;
      const kobo = nairaToKobo(amountRaw);
      if (kobo == null || kobo <= 0) {
        setError('Each deduction must be a number, for example 50000.');
        return;
      }
      if (!description) {
        setError('Add a description for each deduction so the reason is on record.');
        return;
      }
      deductionRows.push({ amountKobo: kobo, description: description.slice(0, 160) });
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await browserApi('/payroll/entries', {
      method: 'POST',
      body: JSON.stringify({
        periodMonth,
        staffId: staff.id,
        grossKobo,
        deductions: deductionRows,
        comments: comments.trim() || undefined,
      }),
    });
    const data = (await res.json()) as { code?: string; message?: string; entry?: Entry };
    setBusy(false);
    if (!res.ok || !data.entry) {
      setError(data.message || data.code || 'Unable to create payroll');
      return;
    }
    setModalOpen(false);
    resetModal();
    setMessage(
      data.entry.status === 'approved'
        ? 'Payroll created and approved.'
        : 'Payroll created. School owner / admin has been notified to approve or decline.',
    );
    await refresh();
  }

  async function openPayslip(entryId: string) {
    setBusy(true);
    setError(null);
    const res = await browserApi(`/payroll/entries/${entryId}`, { method: 'GET', csrf: false });
    const data = (await res.json()) as {
      code?: string;
      message?: string;
      entry?: Entry;
      lines?: PayslipLine[];
      disputes?: Dispute[];
    };
    setBusy(false);
    if (!res.ok || !data.entry) {
      setError(data.message || data.code || 'Unable to open payslip');
      return;
    }
    setDisputeReason('');
    setDisputeLine('');
    setPreview({ entry: data.entry, lines: data.lines ?? [], disputes: data.disputes ?? [] });
  }

  async function submitDispute() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await browserApi(`/payroll/entries/${preview.entry.id}/disputes`, {
      method: 'POST',
      csrf: true,
      body: JSON.stringify({
        reason: disputeReason,
        ...(disputeLine ? { lineCode: disputeLine } : {}),
      }),
    });
    const data = (await res.json()) as {
      code?: string;
      message?: string;
      dispute?: Dispute;
    };
    setBusy(false);
    if (!res.ok || !data.dispute) {
      setError(data.message || data.code || 'Dispute was not submitted');
      return;
    }
    setMessage(`Open ticket ${data.dispute.ticketNumber} sent to accounts and the school owner.`);
    setPreview({
      ...preview,
      disputes: [data.dispute, ...preview.disputes],
    });
    setDisputes((prev) => [data.dispute!, ...prev]);
    setDisputeReason('');
    setDisputeLine('');
  }

  async function sendDisputeReply(ticketId: string) {
    const body = (replyDraft[ticketId] ?? '').trim();
    if (body.length < 2) {
      setError('Reply must be at least 2 characters.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi(`/payroll/disputes/${ticketId}/replies`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ body }),
      });
      const data = (await res.json()) as { dispute?: Dispute; message?: string; code?: string };
      if (!res.ok || !data.dispute) {
        setError(data.message || data.code || 'Reply was not sent');
        return;
      }
      setDisputes((prev) => prev.map((row) => (row.id === ticketId ? data.dispute! : row)));
      setPreview((cur) =>
        cur
          ? {
              ...cur,
              disputes: cur.disputes.map((row) => (row.id === ticketId ? data.dispute! : row)),
            }
          : cur,
      );
      setReplyDraft((cur) => ({ ...cur, [ticketId]: '' }));
      setMessage(`Reply sent on ${data.dispute.ticketNumber}.`);
    } finally {
      setBusy(false);
    }
  }

  async function submitAdvance() {
    const amountKobo = nairaToKobo(advanceAmount);
    if (amountKobo == null || amountKobo <= 0) {
      setError('Advance amount must be a number, for example 20000.');
      return;
    }
    if (advanceReason.trim().length < 10) {
      setError('Explain the advance in at least 10 characters.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/payroll/advances', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ amountKobo, reason: advanceReason.trim() }),
      });
      const data = (await res.json()) as { advance?: Advance; message?: string; code?: string };
      if (!res.ok || !data.advance) {
        setError(data.message || data.code || 'Advance request was not saved');
        return;
      }
      setAdvanceAmount('');
      setAdvanceReason('');
      setMessage(`Advance request ${data.advance.ticketNumber} sent to bursar / school admin.`);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function decideAdvance(id: string, status: 'accepted' | 'declined' | 'closed') {
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi(`/payroll/advances/${id}`, {
        method: 'PATCH',
        csrf: true,
        body: JSON.stringify({ status }),
      });
      const data = (await res.json()) as { advance?: Advance; message?: string; code?: string };
      if (!res.ok || !data.advance) {
        setError(data.message || data.code || 'Advance decision was not saved');
        return;
      }
      setMessage(`Advance ${data.advance.ticketNumber} marked ${status}.`);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function act(entryId: string, action: 'approve' | 'decline') {
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await browserApi(`/payroll/entries/${entryId}/${action}`, { method: 'POST' });
    const data = (await res.json()) as { code?: string; message?: string };
    setBusy(false);
    if (!res.ok) {
      setError(data.message || data.code || `Unable to ${action}`);
      return;
    }
    setMessage(action === 'approve' ? 'Payroll entry approved.' : 'Payroll entry declined.');
    await refresh();
  }

  if (!canOperate) {
    return (
      <div className="ms-mod ms-led ms-pay" data-hydrated="true">
        {error ? <Alert tone="error">{error}</Alert> : null}
        {message ? <Alert tone="info">{message}</Alert> : null}

        <section className="ms-paysetup-block" aria-labelledby="pay-slip-heading">
          <header className="ms-paysetup-block-head">
            <h2 id="pay-slip-heading" className="ms-paysetup-block-title">
              My payslips
            </h2>
            <p className="ms-paysetup-block-lead">
              Posted by bursar or school owner. Drafts waiting approval appear here but cannot be
              downloaded yet.
            </p>
          </header>
          <section className="ms-led-board ms-pay-panel">
            <header className="ms-led-board-head">
              <div>
                <h3>Payslip register</h3>
                <p className="ms-led-meta">One row per payroll. You only see your own record.</p>
              </div>
              <span className="ms-coa-register-count">{entries.length} row(s)</span>
            </header>
          <div className="ms-plat-table-wrap ms-pay-table">
            <table className="ms-plat-table">
              <thead>
                <tr>
                  <th scope="col">Staff ID</th>
                  <th scope="col">Staff Name</th>
                  <th scope="col">Payroll No</th>
                  <th scope="col">Payroll DOS</th>
                  <th scope="col">Download</th>
                  <th scope="col">Pay Period</th>
                  <th scope="col">View Details</th>
                </tr>
              </thead>
              <tbody>
                {entries.length === 0 ? (
                  <tr>
                    <td colSpan={7}>
                      No payslip has been posted for you yet. The table stays visible so you can see
                      when bursar or school owner sends one. Lab seed can add a synthetic sample.
                    </td>
                  </tr>
                ) : (
                  entries.map((entry) => {
                    const issued = entry.status === 'approved' || entry.runStatus === 'transferred';
                    return (
                      <tr key={entry.id}>
                        <td>{entry.staffNumber}</td>
                        <td>{entry.staffName}</td>
                        <td>{entry.runNumber}</td>
                        <td>{formatDos(entry.submittedAt)}</td>
                        <td>
                          {issued ? (
                            <a
                              className="ms-pay-icon-btn"
                              href={`/api/v1/payroll/entries/${encodeURIComponent(entry.id)}/payslip`}
                              download
                              aria-label={`Download payslip ${entry.runNumber}`}
                              title="Download PDF"
                            >
                              <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path
                                  d="M12 3v12m0 0l-4-4m4 4l4-4M5 21h14"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              </svg>
                            </a>
                          ) : (
                            <span className="ms-led-meta">Not issued</span>
                          )}
                        </td>
                        <td>{entry.periodName}</td>
                        <td>
                          <button
                            type="button"
                            className="ms-pay-icon-btn"
                            aria-label={`View details for ${entry.runNumber}`}
                            title="View details"
                            disabled={busy}
                            onClick={() => void openPayslip(entry.id)}
                          >
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                              <path
                                d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                              />
                              <circle
                                cx="12"
                                cy="12"
                                r="3"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                              />
                            </svg>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          </section>
        </section>

        <section className="ms-paysetup-block" aria-labelledby="pay-staff-disputes-heading">
          <header className="ms-paysetup-block-head">
            <h2 id="pay-staff-disputes-heading" className="ms-paysetup-block-title">
              Deduction disputes
            </h2>
            <p className="ms-paysetup-block-lead">
              Challenge a posted deduction from your payslip detail view or reply on open tickets.
            </p>
          </header>
          <section className="ms-led-board ms-pay-panel">
            {disputes.length === 0 ? (
              <p className="ms-led-meta">No deduction disputes yet.</p>
            ) : (
              <ul className="ms-pay-ticket-list">
                {disputes.map((ticket) => (
                  <li key={ticket.id}>
                    <strong>{ticket.ticketNumber}</strong> · {ticket.runNumber} · {ticket.status}
                    <DisputeThread
                      ticket={ticket}
                      accountId={accountId}
                      draft={replyDraft[ticket.id] ?? ''}
                      busy={busy}
                      onDraft={(value) => setReplyDraft((cur) => ({ ...cur, [ticket.id]: value }))}
                      onSend={() => void sendDisputeReply(ticket.id)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </section>

        <section className="ms-paysetup-block" aria-labelledby="pay-staff-advance-heading">
          <header className="ms-paysetup-block-head">
            <h2 id="pay-staff-advance-heading" className="ms-paysetup-block-title">
              Salary advance
            </h2>
            <p className="ms-paysetup-block-lead">
              Request an advance for review. Acceptance is not a bank transfer from this screen.
            </p>
          </header>
          <div className="ms-coa-layout ms-pay-layout">
            <form
              className="ms-led-dock ms-pay-panel ms-pay-advance-form"
              onSubmit={(e) => {
                e.preventDefault();
                void submitAdvance();
              }}
            >
              <header className="ms-led-dock-head">
                <div>
                  <h3>Request advance</h3>
                  <p className="ms-led-meta">Bursar or school admin decides accept / decline.</p>
                </div>
              </header>
              <div className="ms-led-dock-form ms-pay-form">
                <TextField
                  id="pay-adv-amt"
                  label="Amount (naira)"
                  inputMode="decimal"
                  value={advanceAmount}
                  onChange={(e) => setAdvanceAmount(e.target.value)}
                  disabled={busy}
                  required
                />
                <label className="ms-label" htmlFor="pay-adv-reason">
                  Reason
                  <textarea
                    id="pay-adv-reason"
                    className="ms-input"
                    rows={3}
                    minLength={10}
                    maxLength={800}
                    required
                    value={advanceReason}
                    onChange={(e) => setAdvanceReason(e.target.value)}
                    disabled={busy}
                  />
                </label>
                <button type="submit" className="ms-led-primary ms-pay-submit" disabled={busy}>
                  {busy ? 'Sending…' : 'Request advance'}
                </button>
              </div>
            </form>
            <section className="ms-led-board ms-pay-panel" aria-labelledby="pay-adv-history-title">
              <header className="ms-led-board-head">
                <div>
                  <h3 id="pay-adv-history-title">Your requests</h3>
                  <p className="ms-led-meta">Status updates stay on this list.</p>
                </div>
              </header>
              {advances.length === 0 ? (
                <p className="ms-led-meta">No advance requests yet.</p>
              ) : (
                <div className="ms-plat-table-wrap ms-pay-adv-table">
                  <table className="ms-plat-table">
                    <thead>
                      <tr>
                        <th>Ticket</th>
                        <th>Amount</th>
                        <th>Status</th>
                        <th>Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {advances.map((row) => (
                        <tr key={row.id}>
                          <td>{row.ticketNumber}</td>
                          <td>{nairaLabel(row.amountKobo)}</td>
                          <td>{row.status}</td>
                          <td>{row.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </section>
        {preview ? (
          <div className="ms-led-modal-root" role="presentation">
            <button
              type="button"
              className="ms-led-modal-backdrop"
              aria-label="Close"
              onClick={() => setPreview(null)}
            />
            <div className="ms-led-modal" role="dialog" aria-modal="true" aria-labelledby="payslip-title">
              <header className="ms-led-modal-head">
                <h2 id="payslip-title">Payslip {preview.entry.runNumber}</h2>
                <button type="button" className="ms-led-modal-close" onClick={() => setPreview(null)}>
                  Close
                </button>
              </header>
              <div className="ms-led-modal-body">
                <p>
                  {preview.entry.staffName} · {preview.entry.staffNumber}
                </p>
                <p className="ms-led-meta">
                  {preview.entry.periodName} · submitted {formatDos(preview.entry.submittedAt)}
                </p>
                <table className="ms-plat-table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.lines.map((line, i) => (
                      <tr key={`${line.code}-${i}`}>
                        <td>
                          {line.description} ({line.kind})
                        </td>
                        <td className="ms-pay-money">{nairaLabel(line.amountKobo)}</td>
                      </tr>
                    ))}
                    <tr>
                      <td>
                        <strong>Net</strong>
                      </td>
                      <td className="ms-pay-money">
                        <strong>{nairaLabel(preview.entry.netKobo)}</strong>
                      </td>
                    </tr>
                  </tbody>
                </table>
                {preview.entry.comments ? <p>{preview.entry.comments}</p> : null}
                {preview.disputes.length > 0 ? (
                  <div className="ms-pay-tickets">
                    <h3>Open dispute tickets</h3>
                    <ul>
                      {preview.disputes.map((ticket) => (
                        <li key={ticket.id}>
                          <strong>{ticket.ticketNumber}</strong> · {ticket.status}
                          <p>{ticket.reason}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {preview.entry.deductionKobo > 0 &&
                (preview.entry.status === 'approved' || preview.entry.runStatus === 'transferred') ? (
                  <form
                    className="ms-pay-dispute"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void submitDispute();
                    }}
                  >
                    <h3>Dispute a deduction</h3>
                    <label htmlFor="pay-dispute-line">Deduction code (optional)</label>
                    <SelectMenu id="pay-dispute-line" className="ms-input" value={disputeLine} onChange={setDisputeLine} disabled={busy} options={[{ value: "", label: "All deductions on this slip" }, ...preview.lines
                        .filter((line) => line.kind === 'deduction').map((line) => ({ value: String(line.code), label: `${line.code} · ${line.description }` }))]} />
                    <label htmlFor="pay-dispute-reason">Why this deduction is wrong</label>
                    <textarea
                      id="pay-dispute-reason"
                      className="ms-input"
                      rows={4}
                      minLength={10}
                      maxLength={800}
                      required
                      value={disputeReason}
                      onChange={(e) => setDisputeReason(e.target.value)}
                      disabled={busy}
                    />
                    <button type="submit" className="ms-led-primary" disabled={busy}>
                      {busy ? 'Submitting…' : 'Submit dispute'}
                    </button>
                  </form>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="ms-mod ms-led ms-pay" data-hydrated="true">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="info">{message}</Alert> : null}

      <nav className="ms-pay-toolbar ms-fin-filters" aria-label="Payroll actions">
        <p className="ms-led-meta">
          Start a payroll for one staff member. Statutory PAYE is added on top of the deductions you
          enter. Transfer to Accounts Hub still needs a bank reference after approval.
        </p>
        <div className="ms-fin-filters-end">
          <button type="button" className="ms-led-primary" onClick={() => setModalOpen(true)}>
            Start new
          </button>
        </div>
      </nav>

      <div className="ms-pay-kpis" role="tablist" aria-label="Payroll status">
        {kpis.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            data-tone={item.tone}
            className={`ms-pay-kpi${tab === item.id ? ' is-on' : ''}`}
            onClick={() => setTab(item.id)}
          >
            <span>{item.label}</span>
            <strong>{item.value}</strong>
            <em>{item.note}</em>
          </button>
        ))}
      </div>

      <section className="ms-paysetup-block" aria-labelledby="pay-register-heading">
        <header className="ms-paysetup-block-head">
          <h2 id="pay-register-heading" className="ms-paysetup-block-title">
            Payroll register
          </h2>
          <p className="ms-paysetup-block-lead">
            Filter with the status cards above. Staff always see only their own row on their payslip
            page.
          </p>
        </header>
        <section className="ms-led-board ms-pay-panel">
          <header className="ms-led-board-head">
            <div>
              <h3>Entries</h3>
              <p className="ms-led-meta">Created from Start new.</p>
            </div>
            <span className="ms-coa-register-count">{visible.length} shown</span>
          </header>
          {visible.length === 0 ? (
            <div className="ms-pay-empty">
              <strong>No payroll entries in this view</strong>
              <p>Use Start new to create a payroll for a staff member, or pick another status card.</p>
            </div>
          ) : (
            <div className="ms-plat-table-wrap ms-pay-table">
              <table className="ms-plat-table">
                <thead>
                  <tr>
                    <th scope="col">Period</th>
                    <th scope="col">Staff</th>
                    <th scope="col">Gross</th>
                    <th scope="col">Deductions</th>
                    <th scope="col">Net</th>
                    <th scope="col">Status</th>
                    <th scope="col">Comments</th>
                    {canOperate ? <th scope="col">Run</th> : null}
                    {isAdmin ? <th scope="col">Action</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((entry) => (
                    <tr key={entry.id}>
                      <td>{entry.periodName}</td>
                      <td>
                        {entry.staffName}
                        <div className="ms-led-meta">{entry.staffNumber}</div>
                      </td>
                      <td className="ms-pay-money">{nairaLabel(entry.grossKobo)}</td>
                      <td className="ms-pay-money">{nairaLabel(entry.deductionKobo)}</td>
                      <td className="ms-pay-money">{nairaLabel(entry.netKobo)}</td>
                      <td>
                        <span className={statusClass(entry.status)}>{statusLabel(entry.status)}</span>
                      </td>
                      <td>{entry.comments ?? '—'}</td>
                      {canOperate ? (
                        <td>
                          <Link className="ms-pay-run-link" href={`/app/payroll/${entry.payrollRunId}`}>
                            {entry.runNumber}
                          </Link>
                        </td>
                      ) : null}
                      {isAdmin ? (
                        <td>
                          {entry.status === 'pending_approval' && entry.submittedBy !== accountId ? (
                            <div className="ms-pay-row-actions">
                              <button
                                type="button"
                                className="ms-led-primary"
                                disabled={busy}
                                onClick={() => void act(entry.id, 'approve')}
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                className="ms-led-secondary"
                                disabled={busy}
                                onClick={() => void act(entry.id, 'decline')}
                              >
                                Decline
                              </button>
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </section>

      <section className="ms-paysetup-block" aria-labelledby="pay-advances-heading">
        <header className="ms-paysetup-block-head">
          <h2 id="pay-advances-heading" className="ms-paysetup-block-title">
            Salary advance requests
          </h2>
          <p className="ms-paysetup-block-lead">
            Staff request from their payslip page. Accepting does not pay money from this screen.
          </p>
        </header>
        <section className="ms-led-board ms-pay-panel">
          {advances.length === 0 ? (
            <p className="ms-led-meta">No advance requests yet.</p>
          ) : (
            <div className="ms-plat-table-wrap ms-pay-adv-table">
              <table className="ms-plat-table">
                <thead>
                  <tr>
                    <th>Ticket</th>
                    <th>Staff</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th>Reason</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {advances.map((row) => (
                    <tr key={row.id}>
                      <td>{row.ticketNumber}</td>
                      <td>{row.staffName}</td>
                      <td>{nairaLabel(row.amountKobo)}</td>
                      <td>{row.status}</td>
                      <td>{row.reason}</td>
                      <td>
                        {row.status === 'open' ? (
                          <div className="ms-pay-row-actions">
                            <button
                              type="button"
                              className="ms-led-primary"
                              disabled={busy}
                              onClick={() => void decideAdvance(row.id, 'accepted')}
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              className="ms-led-ghost"
                              disabled={busy}
                              onClick={() => void decideAdvance(row.id, 'declined')}
                            >
                              Decline
                            </button>
                          </div>
                        ) : row.status !== 'closed' ? (
                          <button
                            type="button"
                            className="ms-led-ghost"
                            disabled={busy}
                            onClick={() => void decideAdvance(row.id, 'closed')}
                          >
                            Close
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </section>

      <section className="ms-paysetup-block" aria-labelledby="pay-disputes-heading">
        <header className="ms-paysetup-block-head">
          <h2 id="pay-disputes-heading" className="ms-paysetup-block-title">
            Deduction disputes
          </h2>
          <p className="ms-paysetup-block-lead">Reply on open tickets; staff see updates on their payslip.</p>
        </header>
        <section className="ms-led-board ms-pay-panel">
          {disputes.length === 0 ? (
            <p className="ms-led-meta">No open deduction disputes.</p>
          ) : (
            <ul className="ms-pay-ticket-list">
              {disputes.map((ticket) => (
                <li key={ticket.id}>
                  <strong>
                    {ticket.ticketNumber} · {ticket.staffName} · {ticket.runNumber}
                  </strong>
                  <p className="ms-led-meta">
                    {ticket.staffNumber} · {ticket.periodName} · {ticket.status}
                  </p>
                  <DisputeThread
                    ticket={ticket}
                    accountId={accountId}
                    draft={replyDraft[ticket.id] ?? ''}
                    busy={busy}
                    onDraft={(value) => setReplyDraft((cur) => ({ ...cur, [ticket.id]: value }))}
                    onSend={() => void sendDisputeReply(ticket.id)}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      </section>

      {modalOpen && canOperate ? (
        <div className="ms-led-modal-root" role="presentation">
          <button
            type="button"
            className="ms-led-modal-backdrop"
            aria-label="Close"
            onClick={() => !busy && setModalOpen(false)}
          />
          <div
            className="ms-led-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pay-create-title"
          >
            <header className="ms-led-modal-head">
              <h2 id="pay-create-title">Create New Payroll</h2>
              <button
                type="button"
                className="ms-led-modal-close"
                onClick={() => !busy && setModalOpen(false)}
              >
                ×
              </button>
            </header>
            <form className="ms-led-modal-body" onSubmit={onCreate}>
              <TextField
                id="pay-period-month"
                label="Period"
                type="month"
                value={periodMonth}
                onChange={(e) => setPeriodMonth(e.target.value)}
                disabled={busy}
                required
              />
              <StaffSuggest value={staff} onChange={setStaff} disabled={busy} />
              <TextField
                id="pay-gross"
                label="Gross salary"
                inputMode="decimal"
                value={gross}
                onChange={(e) => setGross(e.target.value)}
                placeholder="e.g NGN 50,000"
                disabled={busy}
                required
              />
              {deductions.map((row, index) => (
                <div key={index} className="ms-pay-deduct">
                  <div className="ms-pay-deduct-row">
                    <TextField
                      id={`pay-deduct-${index}`}
                      label={index === 0 ? 'Deductions' : `Deduction ${index + 1}`}
                      inputMode="decimal"
                      value={row.amount}
                      onChange={(e) =>
                        setDeductions((prev) =>
                          prev.map((item, i) => (i === index ? { ...item, amount: e.target.value } : item)),
                        )
                      }
                      placeholder="e.g NGN 50,000"
                      disabled={busy}
                    />
                    {index === deductions.length - 1 ? (
                      <button
                        type="button"
                        className="ms-pay-addmore"
                        aria-label="Add more"
                        title="Add more"
                        disabled={busy || deductions.length >= 20}
                        onClick={() =>
                          setDeductions((prev) => [...prev, { amount: '', description: '' }])
                        }
                      >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="2" />
                          <path d="M12 7v10M7 12h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                        </svg>
                      </button>
                    ) : null}
                  </div>
                  <TextField
                    id={`pay-deduct-desc-${index}`}
                    label={index === 0 ? 'Description' : `Description ${index + 1}`}
                    value={row.description}
                    onChange={(e) =>
                      setDeductions((prev) =>
                        prev.map((item, i) =>
                          i === index ? { ...item, description: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder="Reason for this deduction"
                    maxLength={160}
                    disabled={busy}
                  />
                </div>
              ))}
              <label className="ms-field">
                <span className="ms-label">Comments</span>
                <textarea
                  id="pay-comments"
                  className="ms-input"
                  rows={3}
                  maxLength={500}
                  value={comments}
                  onChange={(e) => setComments(e.target.value)}
                  disabled={busy}
                />
              </label>
              <div className="ms-led-modal-actions">
                <button
                  type="button"
                  className="ms-led-secondary"
                  disabled={busy}
                  onClick={() => setModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="ms-led-primary" disabled={busy}>
                  {busy ? 'Creating…' : 'Create'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
