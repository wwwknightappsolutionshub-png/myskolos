'use client';

import { FormEvent, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { DashBoard } from '@/components/dash/DashLayout';

type LeaveType = {
  id: string;
  code: string;
  name: string;
  entitlementDaysPerYear: number;
  active: boolean;
};
type LeaveReq = {
  id: string;
  staffName: string;
  leaveTypeName: string;
  startsOn: string;
  endsOn: string;
  days: number;
  reason: string;
  status: string;
  canDecide: boolean;
};
type Balance = {
  staffName: string;
  leaveTypeName: string;
  year: number;
  entitlementDays: number;
  approvedDays: number;
  remainingDays: number;
};

export function HrLeaveClient({
  admin,
  types: initialTypes,
  requests: initialRequests,
  balances: initialBalances,
}: {
  admin: boolean;
  types: LeaveType[];
  requests: LeaveReq[];
  balances: Balance[];
}) {
  const [types, setTypes] = useState(initialTypes);
  const [requests, setRequests] = useState(initialRequests);
  const [balances, setBalances] = useState(initialBalances);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [typeName, setTypeName] = useState('');
  const [entitlement, setEntitlement] = useState('10');
  const [leaveTypeId, setLeaveTypeId] = useState(initialTypes.find((t) => t.active)?.id ?? '');
  const [startsOn, setStartsOn] = useState('');
  const [endsOn, setEndsOn] = useState('');
  const [reason, setReason] = useState('');
  const [history, setHistory] = useState<Array<{ action: string; detail: string | null; at: string }>>([]);

  async function refresh() {
    const [t, r, b] = await Promise.all([
      browserApi('/hr/leave/types', { method: 'GET', csrf: false }),
      browserApi('/hr/leave/requests', { method: 'GET', csrf: false }),
      browserApi('/hr/leave/balances', { method: 'GET', csrf: false }),
    ]);
    if (t.ok) {
      const data = (await t.json()) as { types: LeaveType[] };
      setTypes(data.types);
    }
    if (r.ok) {
      const data = (await r.json()) as { requests: LeaveReq[] };
      setRequests(data.requests);
    }
    if (b.ok) {
      const data = (await b.json()) as { balances: Balance[] };
      setBalances(data.balances);
    }
  }

  async function onCreateType(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await browserApi('/hr/leave/types', {
      method: 'POST',
      csrf: true,
      body: JSON.stringify({
        code,
        name: typeName,
        entitlementDaysPerYear: Number(entitlement),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
    setBusy(false);
    if (!res.ok) {
      setError(data.message ?? data.code ?? 'Leave type was not saved.');
      return;
    }
    setMessage('Leave type saved. Staff can apply against it.');
    setCode('');
    setTypeName('');
    await refresh();
  }

  async function onApply(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await browserApi('/hr/leave/requests', {
      method: 'POST',
      csrf: true,
      body: JSON.stringify({ leaveTypeId, startsOn, endsOn, reason }),
    });
    const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
    setBusy(false);
    if (!res.ok) {
      setError(data.message ?? data.code ?? 'Leave was not submitted.');
      return;
    }
    setMessage('Leave application submitted.');
    setReason('');
    await refresh();
  }

  async function decide(id: string, action: 'approve' | 'reject') {
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await browserApi(`/hr/leave/requests/${id}/${action}`, {
      method: 'POST',
      csrf: true,
      body: '{}',
    });
    const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
    setBusy(false);
    if (!res.ok) {
      setError(data.message ?? data.code ?? 'Decision was not saved.');
      return;
    }
    setMessage(action === 'approve' ? 'Approved. Balance uses approved days only.' : 'Rejected.');
    await refresh();
  }

  async function loadHistory(id: string) {
    setBusy(true);
    setError(null);
    const res = await browserApi(`/hr/leave/requests/${id}`, { method: 'GET', csrf: false });
    const data = (await res.json().catch(() => ({}))) as {
      history?: Array<{ action: string; detail: string | null; at: string }>;
      message?: string;
      code?: string;
    };
    setBusy(false);
    if (!res.ok) {
      setError(data.message ?? data.code ?? 'History was not loaded.');
      return;
    }
    setHistory(data.history ?? []);
  }

  const activeTypes = types.filter((t) => t.active);

  return (
    <DashBoard
      title="Leave"
      subtitle="School-configured types and yearly days. Calendar days inclusive. Not payroll and not the pupil register."
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="info">{message}</Alert> : null}

      {admin ? (
        <form className="ms-led-form" onSubmit={(e) => void onCreateType(e)}>
          <h3 className="ms-led-h">Leave type (school policy)</h3>
          <label className="ms-label" htmlFor="lv-code">
            Code
            <input
              id="lv-code"
              className="ms-input"
              value={code}
              required
              minLength={2}
              maxLength={16}
              disabled={busy}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          <label className="ms-label" htmlFor="lv-name">
            Name
            <input
              id="lv-name"
              className="ms-input"
              value={typeName}
              required
              minLength={2}
              maxLength={80}
              disabled={busy}
              onChange={(e) => setTypeName(e.target.value)}
            />
          </label>
          <label className="ms-label" htmlFor="lv-days">
            Days per calendar year
            <input
              id="lv-days"
              className="ms-input"
              type="number"
              min={0}
              max={366}
              value={entitlement}
              required
              disabled={busy}
              onChange={(e) => setEntitlement(e.target.value)}
            />
          </label>
          <button type="submit" className="ms-led-primary" disabled={busy}>
            Save type
          </button>
        </form>
      ) : null}

      {activeTypes.length === 0 ? (
        <p>
          {admin
            ? 'Create a leave type before staff can apply.'
            : 'No leave types are configured yet. Ask a school administrator.'}
        </p>
      ) : (
        <form className="ms-led-form" onSubmit={(e) => void onApply(e)}>
          <h3 className="ms-led-h">Apply for leave</h3>
          <label className="ms-label" htmlFor="lv-type">
            Type
            <select
              id="lv-type"
              className="ms-input"
              value={leaveTypeId}
              disabled={busy}
              onChange={(e) => setLeaveTypeId(e.target.value)}
            >
              {activeTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.entitlementDaysPerYear} days/year)
                </option>
              ))}
            </select>
          </label>
          <label className="ms-label" htmlFor="lv-start">
            From
            <input
              id="lv-start"
              className="ms-input"
              type="date"
              value={startsOn}
              required
              disabled={busy}
              onChange={(e) => setStartsOn(e.target.value)}
            />
          </label>
          <label className="ms-label" htmlFor="lv-end">
            To
            <input
              id="lv-end"
              className="ms-input"
              type="date"
              value={endsOn}
              required
              disabled={busy}
              onChange={(e) => setEndsOn(e.target.value)}
            />
          </label>
          <label className="ms-label" htmlFor="lv-reason">
            Reason
            <textarea
              id="lv-reason"
              className="ms-input"
              value={reason}
              required
              minLength={2}
              maxLength={800}
              rows={3}
              disabled={busy}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <button type="submit" className="ms-led-primary" disabled={busy}>
            Submit application
          </button>
        </form>
      )}

      <h3 className="ms-led-h">Balances ({new Date().getUTCFullYear()})</h3>
      {balances.length === 0 ? (
        <p>No balances yet.</p>
      ) : (
        <div className="ms-plat-table-wrap">
          <table className="ms-plat-table">
            <thead>
              <tr>
                {admin ? <th scope="col">Staff</th> : null}
                <th scope="col">Type</th>
                <th scope="col">Entitlement</th>
                <th scope="col">Approved</th>
                <th scope="col">Remaining</th>
              </tr>
            </thead>
            <tbody>
              {balances.map((b) => (
                <tr key={`${b.staffName}-${b.leaveTypeName}-${b.year}`}>
                  {admin ? <td>{b.staffName}</td> : null}
                  <td>{b.leaveTypeName}</td>
                  <td>{b.entitlementDays}</td>
                  <td>{b.approvedDays}</td>
                  <td>{b.remainingDays}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3 className="ms-led-h">History</h3>
      {requests.length === 0 ? (
        <p>No leave applications.</p>
      ) : (
        <div className="ms-plat-table-wrap">
          <table className="ms-plat-table">
            <thead>
              <tr>
                <th scope="col">Staff</th>
                <th scope="col">Type</th>
                <th scope="col">Dates</th>
                <th scope="col">Days</th>
                <th scope="col">Status</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((r) => (
                <tr key={r.id}>
                  <td>{r.staffName}</td>
                  <td>{r.leaveTypeName}</td>
                  <td>
                    {r.startsOn} – {r.endsOn}
                  </td>
                  <td>{r.days}</td>
                  <td>{r.status}</td>
                  <td>
                    <button
                      type="button"
                      className="ms-led-secondary"
                      disabled={busy}
                      onClick={() => void loadHistory(r.id)}
                    >
                      Events
                    </button>
                    {r.canDecide ? (
                      <>
                        {' '}
                        <button
                          type="button"
                          className="ms-led-primary"
                          disabled={busy}
                          onClick={() => void decide(r.id, 'approve')}
                        >
                          Approve
                        </button>{' '}
                        <button
                          type="button"
                          className="ms-led-secondary"
                          disabled={busy}
                          onClick={() => void decide(r.id, 'reject')}
                        >
                          Reject
                        </button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {history.length > 0 ? (
        <ul>
          {history.map((h) => (
            <li key={`${h.action}-${h.at}`}>
              {h.at}: {h.action}
              {h.detail ? ` — ${h.detail}` : ''}
            </li>
          ))}
        </ul>
      ) : null}
    </DashBoard>
  );
}
