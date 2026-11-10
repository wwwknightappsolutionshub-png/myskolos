'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Alert, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Caps = {
  admin?: boolean;
  houseMaster?: boolean;
  parent?: boolean;
  student?: boolean;
  formTeacher?: boolean;
  canOps?: boolean;
  canRead?: boolean;
};

type Term = { id: string; academicYearId: string; name: string; startsOn?: string; endsOn?: string };
type Hostel = { id: string; name: string; genderFor: 'boys' | 'girls' };
type Boarder = {
  studentId: string;
  name: string;
  studentNumber: string;
  className: string;
  classTeacher: string;
  roomName: string;
  occupants: number;
};
type LeaveOut = {
  id: string;
  hostelId: string;
  hostelName: string;
  studentId: string;
  studentName: string;
  startsOn: string;
  endsOn: string;
  reason: string;
  status: string;
};
type Visitor = {
  id: string;
  hostelId: string;
  visitorName: string;
  studentName: string | null;
  purpose: string;
  arrivedAt: string;
  leftAt: string | null;
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function isOpenLeave(status: string): boolean {
  return status === 'pending' || status === 'approved' || status === 'out' || status === 'late';
}

export function BoardersClient() {
  const [error, setError] = useState<string | null>(null);
  const [caps, setCaps] = useState<Caps | null>(null);
  const [terms, setTerms] = useState<Term[]>([]);
  const [hostels, setHostels] = useState<Hostel[]>([]);
  const [hostelId, setHostelId] = useState('');
  const [boarders, setBoarders] = useState<Boarder[]>([]);
  const [leaveOuts, setLeaveOuts] = useState<LeaveOut[]>([]);
  const [visitors, setVisitors] = useState<Visitor[]>([]);
  const [leaveTab, setLeaveTab] = useState<'open' | 'past'>('open');
  const [visitorDay, setVisitorDay] = useState(todayIso());
  const [toast, setToast] = useState('');
  const [reqHostelId, setReqHostelId] = useState('');
  const [reqBoarders, setReqBoarders] = useState<Boarder[]>([]);

  const currentTerm = useMemo(() => {
    const day = todayIso();
    return terms.find((t) => t.startsOn && t.endsOn && t.startsOn <= day && day <= t.endsOn) ?? terms[0] ?? null;
  }, [terms]);

  const selectedHostel = hostels.find((h) => h.id === hostelId) ?? null;
  const showVisitors = Boolean(caps?.admin || caps?.houseMaster || caps?.formTeacher);
  const canRequest = Boolean(caps?.parent || caps?.student);
  const canDecide = Boolean(caps?.canOps);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 2000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const load = useCallback(async () => {
    const ctxRes = await browserApi('/hostels/context', { method: 'GET', csrf: false });
    if (!ctxRes.ok) {
      const body = (await ctxRes.json()) as { message?: string };
      setError(body.message ?? 'Unable to load Boarders');
      return;
    }
    const ctx = (await ctxRes.json()) as { caps: Caps; terms: Term[] };
    setCaps(ctx.caps);
    setTerms(ctx.terms ?? []);
    const listRes = await browserApi('/hostels', { method: 'GET', csrf: false });
    if (!listRes.ok) return;
    const list = (await listRes.json()) as { hostels: Hostel[] };
    const next = list.hostels ?? [];
    setHostels(next);
    setHostelId((cur) => (cur && next.some((h) => h.id === cur) ? cur : next.length === 1 ? next[0]!.id : ''));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!currentTerm) {
      setBoarders([]);
      return;
    }
    const q = [
      `academicTermId=${encodeURIComponent(currentTerm.id)}`,
      hostelId ? `hostelId=${encodeURIComponent(hostelId)}` : '',
    ]
      .filter(Boolean)
      .join('&');
    void browserApi(`/hostels/boarders?${q}`, { method: 'GET', csrf: false })
      .then((r) => r.json())
      .then((b: { boarders?: Boarder[] }) => setBoarders(b.boarders ?? []));
  }, [hostelId, currentTerm]);

  const loadLeave = useCallback(async () => {
    const res = await browserApi('/hostels/leave-outs', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const body = (await res.json()) as { leaveOuts: LeaveOut[] };
    setLeaveOuts(body.leaveOuts ?? []);
  }, []);

  useEffect(() => {
    void loadLeave();
  }, [loadLeave]);

  useEffect(() => {
    if (!canRequest || !reqHostelId || !currentTerm) {
      setReqBoarders([]);
      return;
    }
    void browserApi(
      `/hostels/boarders?hostelId=${encodeURIComponent(reqHostelId)}&academicTermId=${encodeURIComponent(currentTerm.id)}`,
      { method: 'GET', csrf: false },
    )
      .then((r) => r.json())
      .then((b: { boarders?: Boarder[] }) => setReqBoarders(b.boarders ?? []));
  }, [canRequest, reqHostelId, currentTerm]);

  useEffect(() => {
    if (!showVisitors) {
      setVisitors([]);
      return;
    }
    void browserApi('/hostels/visitors', { method: 'GET', csrf: false })
      .then((r) => r.json())
      .then((b: { visitors?: Visitor[] }) => setVisitors(b.visitors ?? []));
  }, [showVisitors]);

  const scopedLeave = leaveOuts.filter((l) => !hostelId || l.hostelId === hostelId);
  const shownLeave = scopedLeave.filter((l) => (leaveTab === 'open' ? isOpenLeave(l.status) : !isOpenLeave(l.status)));
  const dayVisitors = visitors.filter((v) => {
    if (hostelId && v.hostelId !== hostelId) return false;
    return v.arrivedAt.slice(0, 10) === visitorDay;
  });

  async function requestLeave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const res = await browserApi('/hostels/leave-outs', {
      method: 'POST',
      body: JSON.stringify({
        hostelId: fd.get('hostelId'),
        studentId: fd.get('studentId'),
        startsOn: fd.get('startsOn'),
        endsOn: fd.get('endsOn'),
        reason: fd.get('reason'),
      }),
    });
    if (!res.ok) {
      const body = (await res.json()) as { message?: string };
      setError(body.message ?? 'Could not request leave-out');
      return;
    }
    setToast('Leave-out requested.');
    e.currentTarget.reset();
    void loadLeave();
  }

  async function setLeaveStatus(id: string, status: 'approved' | 'denied' | 'out' | 'returned') {
    const res = await browserApi(`/hostels/leave-outs/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      const body = (await res.json()) as { message?: string };
      setError(body.message ?? 'Could not update leave-out');
      return;
    }
    setToast('Leave-out updated.');
    void loadLeave();
  }

  if (!caps && !error) return <p>Loading Boarders…</p>;

  return (
    <div className="ms-desk ms-boarders-desk ms-house-desk">
      {toast ? (
        <div className="ms-transport-toast-full" role="status">
          <p>{toast}</p>
        </div>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="ms-boarders-toolbar">
        <label className="ms-field">
          <span className="ms-label">Hostel</span>
          <select className="ms-input" value={hostelId} onChange={(e) => setHostelId(e.target.value)}>
            <option value="">Select One</option>
            {hostels.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name} ({h.genderFor === 'boys' ? 'Boys' : 'Girls'})
              </option>
            ))}
          </select>
        </label>
        <Link href="/app/facilities/hostels" className="ms-led-primary">
          Create New
        </Link>
      </div>

      <section className="ms-desk-panel">
        <h2>
          {selectedHostel ? `${selectedHostel.name}: boarders` : 'Boarders'}
          {currentTerm ? ` · ${currentTerm.name}` : ''}
        </h2>
        <p className="ms-led-meta">{boarders.length} boarder{boarders.length === 1 ? '' : 's'}.</p>
        {hostelId ? (
          <div className="ms-plat-table-wrap">
            <table className="ms-plat-table ms-hostel-table ms-house-table ms-house-table--boarders">
              <thead>
                <tr>
                  <th>Name of student</th>
                  <th>Students ID</th>
                  <th>Class</th>
                  <th>Class teacher</th>
                  <th>Room No</th>
                  <th className="ms-hostel-num">Occupants</th>
                </tr>
              </thead>
              <tbody>
                {boarders.length === 0 ? (
                  <tr>
                    <td colSpan={6}>No boarders in this hostel this term.</td>
                  </tr>
                ) : (
                  boarders.map((b) => (
                    <tr key={b.studentId}>
                      <td>{b.name}</td>
                      <td>{b.studentNumber}</td>
                      <td>{b.className}</td>
                      <td>{b.classTeacher}</td>
                      <td>{b.roomName}</td>
                      <td className="ms-hostel-num">{b.occupants}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="ms-led-meta">Select a hostel to see boarders.</p>
        )}
      </section>

      <section className="ms-desk-panel">
        <h2>Leave out</h2>
        <p className="ms-led-meta">
          Parents ask in their app. Approve or refuse, then mark the child out and back. A child not back on time shows
          as late; no message is sent.
        </p>
        <div className="ms-perf-pills" role="tablist">
          <button
            type="button"
            className={leaveTab === 'open' ? 'ms-perf-pill ms-perf-pill--on' : 'ms-perf-pill'}
            onClick={() => setLeaveTab('open')}
          >
            Open
          </button>
          <button
            type="button"
            className={leaveTab === 'past' ? 'ms-perf-pill ms-perf-pill--on' : 'ms-perf-pill'}
            onClick={() => setLeaveTab('past')}
          >
            Past
          </button>
        </div>
        {canRequest ? (
          <form className="ms-hostel-leave-form" onSubmit={(e) => void requestLeave(e)}>
            <div className="ms-hostel-datetime">
              <label className="ms-field">
                <span className="ms-label">Hostel</span>
                <select
                  className="ms-input"
                  name="hostelId"
                  required
                  value={reqHostelId}
                  onChange={(e) => setReqHostelId(e.target.value)}
                >
                  <option value="">Select One</option>
                  {hostels.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ms-field">
                <span className="ms-label">Student</span>
                <select className="ms-input" name="studentId" required disabled={!reqHostelId} defaultValue="">
                  <option value="">Select One</option>
                  {reqBoarders.map((b) => (
                    <option key={b.studentId} value={b.studentId}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="ms-hostel-datetime">
              <TextField id="brd-leave-start" name="startsOn" label="Starts on" type="date" required />
              <TextField id="brd-leave-end" name="endsOn" label="Ends on" type="date" required />
            </div>
            <TextField id="brd-leave-reason" name="reason" label="Reason" required />
            <div className="ms-led-modal-actions">
              <button type="submit" className="ms-led-primary">
                Request leave-out
              </button>
            </div>
          </form>
        ) : null}
        {shownLeave.length === 0 ? (
          <p className="ms-led-meta">
            {leaveTab === 'open'
              ? 'No leave out waiting, approved or under way.'
              : 'No past leave-out records.'}
          </p>
        ) : (
          <div className="ms-plat-table-wrap">
            <table className="ms-plat-table ms-hostel-table ms-house-table ms-house-table--leave-short">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Dates</th>
                  <th>Reason</th>
                  <th>Status</th>
                  {canDecide ? <th></th> : null}
                </tr>
              </thead>
              <tbody>
                {shownLeave.map((l) => (
                  <tr key={l.id}>
                    <td>{l.studentName}</td>
                    <td>
                      {l.startsOn} – {l.endsOn}
                    </td>
                    <td>{l.reason}</td>
                    <td>
                      <span className={`ms-hostel-status ms-hostel-status--${l.status}`}>{l.status}</span>
                    </td>
                    {canDecide ? (
                      <td>
                        {l.status === 'pending' ? (
                          <>
                            <button type="button" className="ms-transport-link" onClick={() => void setLeaveStatus(l.id, 'approved')}>
                              Approve
                            </button>{' '}
                            <button type="button" className="ms-transport-link" onClick={() => void setLeaveStatus(l.id, 'denied')}>
                              Refuse
                            </button>
                          </>
                        ) : null}
                        {l.status === 'approved' ? (
                          <button type="button" className="ms-transport-link" onClick={() => void setLeaveStatus(l.id, 'out')}>
                            Mark out
                          </button>
                        ) : null}
                        {l.status === 'out' || l.status === 'late' ? (
                          <button type="button" className="ms-transport-link" onClick={() => void setLeaveStatus(l.id, 'returned')}>
                            Mark back
                          </button>
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {showVisitors ? (
        <section className="ms-desk-panel">
          <h2>Visitor log</h2>
          <p className="ms-led-meta">Who came to see a boarder, and when they arrived and left. Parents do not see this log.</p>
          <label className="ms-field">
            <span className="ms-label">Day</span>
            <input className="ms-input" type="date" value={visitorDay} onChange={(e) => setVisitorDay(e.target.value)} />
          </label>
          {dayVisitors.length === 0 ? (
            <p className="ms-led-meta">No visitors logged on this day.</p>
          ) : (
            <div className="ms-plat-table-wrap">
              <table className="ms-plat-table ms-hostel-table ms-house-table ms-house-table--visit-day">
                <thead>
                  <tr>
                    <th>Visitor</th>
                    <th>Boarder</th>
                    <th>Purpose</th>
                    <th>Arrived</th>
                    <th>Left</th>
                  </tr>
                </thead>
                <tbody>
                  {dayVisitors.map((v) => (
                    <tr key={v.id}>
                      <td>{v.visitorName}</td>
                      <td>{v.studentName || '—'}</td>
                      <td>{v.purpose || '—'}</td>
                      <td>{v.arrivedAt.replace('T', ' ').slice(0, 16)}</td>
                      <td>{v.leftAt ? v.leftAt.replace('T', ' ').slice(0, 16) : 'On site'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
