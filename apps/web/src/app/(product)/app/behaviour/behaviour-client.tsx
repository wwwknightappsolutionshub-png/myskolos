'use client';

import { FormEvent, useMemo, useState } from 'react';
import { Alert, TextField, SelectMenu } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Incident = {
  id: string;
  happenedOn: string;
  title: string;
  body: string;
  status: string;
  createdBy: string;
  assignedName: string | null;
  students: Array<{ studentId: string; name: string }>;
  canDecide: boolean;
};

type Detail = {
  incident: Incident;
  decision: { outcome: string; confidentialNotes: string | null } | null;
  followups: Array<{ id: string; body: string; dueOn: string | null; status: string }>;
};

type Summary = {
  total: number;
  open: number;
  decided: number;
  byMonth: Array<{ month: string; count: number }>;
};

export function BehaviourClient({
  admin,
  incidents: initial,
  summary: initialSummary,
}: {
  admin: boolean;
  incidents: Incident[];
  summary: Summary;
}) {
  const [incidents, setIncidents] = useState(initial);
  const [summary, setSummary] = useState(initialSummary);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [happenedOn, setHappenedOn] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [studentQ, setStudentQ] = useState('');
  const [hits, setHits] = useState<Array<{ id: string; name: string }>>([]);
  const [picked, setPicked] = useState<Array<{ id: string; name: string }>>([]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [outcome, setOutcome] = useState('');
  const [notes, setNotes] = useState('');
  const [followBody, setFollowBody] = useState('');
  const [dueOn, setDueOn] = useState('');
  const [assigneeQ, setAssigneeQ] = useState('');
  const [assigneeHits, setAssigneeHits] = useState<Array<{ accountId: string; name: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'overview' | 'record' | 'incidents'>('incidents');

  async function refresh() {
    const res = await browserApi('/behaviour/incidents', { method: 'GET', csrf: false });
    if (res.ok) {
      const data = (await res.json()) as { incidents: Incident[]; summary?: Summary };
      setIncidents(data.incidents);
      if (data.summary) setSummary(data.summary);
    }
  }

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return incidents.filter((row) => {
      if (status && row.status !== status) return false;
      if (!needle) return true;
      const names = row.students.map((s) => s.name).join(' ');
      return `${row.title} ${names} ${row.assignedName ?? ''}`.toLowerCase().includes(needle);
    });
  }, [incidents, q, status]);
  const pageRows = visible.slice(page * 10, page * 10 + 10);
  const monthMax = Math.max(1, ...summary.byMonth.map((row) => row.count));

  async function searchStudents(q: string) {
    setStudentQ(q);
    if (q.trim().length < 1) {
      setHits([]);
      return;
    }
    const res = await browserApi(`/medics/students?q=${encodeURIComponent(q)}`, { method: 'GET', csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as { students: Array<{ id: string; givenName?: string; familyName?: string; name?: string }> };
    setHits(
      (data.students ?? []).map((s) => ({
        id: s.id,
        name: s.name ?? `${s.givenName ?? ''} ${s.familyName ?? ''}`.trim(),
      })),
    );
  }

  async function searchStaff(q: string) {
    setAssigneeQ(q);
    if (q.trim().length < 1) {
      setAssigneeHits([]);
      return;
    }
    const res = await browserApi(`/medics/staff?q=${encodeURIComponent(q)}`, { method: 'GET', csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as { staff: Array<{ accountId: string; name: string }> };
    setAssigneeHits(data.staff ?? []);
  }

  async function recordIncident(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await browserApi('/behaviour/incidents', {
        method: 'POST',
        body: JSON.stringify({
          happenedOn,
          title,
          body,
          studentIds: picked.map((s) => s.id),
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { message?: string };
        setError(err.message ?? 'Unable to record incident');
        return;
      }
      setMessage('Incident recorded');
      setTitle('');
      setBody('');
      setPicked([]);
      setTab('incidents');
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function openDetail(id: string) {
    setError(null);
    const res = await browserApi(`/behaviour/incidents/${id}`, { method: 'GET', csrf: false });
    if (!res.ok) {
      setError('Unable to open incident');
      return;
    }
    setDetail((await res.json()) as Detail);
    setTab('incidents');
  }

  async function assign(accountId: string) {
    if (!detail) return;
    setError(null);
    const res = await browserApi(`/behaviour/incidents/${detail.incident.id}/assign`, {
      method: 'POST',
      body: JSON.stringify({ assigneeAccountId: accountId }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { message?: string };
      setError(err.message ?? 'Unable to assign reviewer');
      return;
    }
    setDetail((await res.json()) as Detail);
    setAssigneeQ('');
    setAssigneeHits([]);
    setMessage('Reviewer assigned');
    await refresh();
  }

  async function decide(e: FormEvent) {
    e.preventDefault();
    if (!detail) return;
    const res = await browserApi(`/behaviour/incidents/${detail.incident.id}/decide`, {
      method: 'POST',
      body: JSON.stringify({ outcome, confidentialNotes: notes || undefined }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { message?: string };
      setError(err.message ?? 'Unable to record decision');
      return;
    }
    setDetail((await res.json()) as Detail);
    setOutcome('');
    setNotes('');
    setMessage('Decision recorded');
    await refresh();
  }

  async function addFollowup(e: FormEvent) {
    e.preventDefault();
    if (!detail) return;
    const res = await browserApi(`/behaviour/incidents/${detail.incident.id}/followups`, {
      method: 'POST',
      body: JSON.stringify({ body: followBody, ...(dueOn ? { dueOn } : {}) }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { message?: string };
      setError(err.message ?? 'Unable to add follow-up');
      return;
    }
    setDetail((await res.json()) as Detail);
    setFollowBody('');
    setDueOn('');
    setMessage('Follow-up recorded');
  }

  async function complete(id: string) {
    const res = await browserApi(`/behaviour/followups/${id}/complete`, { method: 'POST', body: '{}' });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { message?: string };
      setError(err.message ?? 'Unable to complete follow-up');
      return;
    }
    setDetail((await res.json()) as Detail);
    await refresh();
  }

  return (
    <div className="ms-bh-workspace">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="info">{message}</Alert> : null}

      <div className="ms-bh-tabs" role="tablist" aria-label="Behaviour sections">
        <button
          type="button"
          role="tab"
          id="bh-tab-overview"
          className="ms-bh-tab"
          aria-selected={tab === 'overview'}
          aria-controls="bh-panel-overview"
          onClick={() => setTab('overview')}
        >
          Overview
        </button>
        <button
          type="button"
          role="tab"
          id="bh-tab-record"
          className="ms-bh-tab"
          aria-selected={tab === 'record'}
          aria-controls="bh-panel-record"
          onClick={() => setTab('record')}
        >
          Record incident
        </button>
        <button
          type="button"
          role="tab"
          id="bh-tab-incidents"
          className="ms-bh-tab"
          aria-selected={tab === 'incidents'}
          aria-controls="bh-panel-incidents"
          onClick={() => setTab('incidents')}
        >
          Your incident list
        </button>
      </div>

      <div
        role="tabpanel"
        id="bh-panel-overview"
        className="ms-bh-tabpanel"
        aria-labelledby="bh-tab-overview"
        hidden={tab !== 'overview'}
      >
        {tab === 'overview' ? (
          <section className="ms-bh-card" aria-label="Behaviour overview">
            <header className="ms-bh-card__head">
              <div>
                <p className="ms-bh-card__kicker">Summary</p>
                <h2>Incident overview</h2>
              </div>
            </header>
            <p className="ms-bh-card__lede">
              Counts reflect incidents you are allowed to see. This is not a pupil behaviour score and is not visible to
              parents or students.
            </p>
            <div className="ms-bh-overview-grid">
              <div className="ms-bh-kpis">
                <article>
                  <span>Total visible</span>
                  <strong>{summary.total}</strong>
                </article>
                <article>
                  <span>Open</span>
                  <strong>{summary.open}</strong>
                </article>
                <article>
                  <span>Decided</span>
                  <strong>{summary.decided}</strong>
                </article>
              </div>
              <article className="ms-bh-chart">
                <h2>By month</h2>
                <p>Dates incidents happened.</p>
                {summary.byMonth.length === 0 ? (
                  <p>No incidents yet.</p>
                ) : (
                  <ul className="ms-bh-bars">
                    {summary.byMonth.map((row) => (
                      <li key={row.month}>
                        <span>{row.month}</span>
                        <span className="ms-bh-track" aria-hidden="true">
                          <span style={{ width: `${(row.count / monthMax) * 100}%` }} />
                        </span>
                        <strong>{row.count}</strong>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            </div>
          </section>
        ) : null}
      </div>

      <div
        role="tabpanel"
        id="bh-panel-record"
        className="ms-bh-tabpanel"
        aria-labelledby="bh-tab-record"
        hidden={tab !== 'record'}
      >
        {tab === 'record' ? (
          <section className="ms-bh-card" aria-label="Record an incident">
            <header className="ms-bh-card__head">
              <div>
                <p className="ms-bh-card__kicker">New case</p>
                <h2>Record an incident</h2>
              </div>
            </header>
            <p className="ms-bh-card__lede">
              Add pupils involved, then save. Only staff on the need-to-know list can open the case afterward.
            </p>
            <form className="ms-hostel-stack ms-bh-record" onSubmit={(e) => void recordIncident(e)}>
              <label className="ms-field">
                <span className="ms-label">When</span>
                <input
                  className="ms-input"
                  type="date"
                  value={happenedOn}
                  onChange={(e) => setHappenedOn(e.target.value)}
                  required
                />
              </label>
              <TextField id="bh-title" label="Title" value={title} onChange={(e) => setTitle(e.target.value)} required />
              <label className="ms-field">
                <span className="ms-label">What happened</span>
                <textarea className="ms-input" value={body} onChange={(e) => setBody(e.target.value)} required rows={4} />
              </label>
              <TextField
                id="bh-stu"
                label="Students involved"
                value={studentQ}
                onChange={(e) => void searchStudents(e.target.value)}
                placeholder="Search name"
              />
              {hits.length > 0 ? (
                <ul className="ms-bh-pick-list">
                  {hits.map((h) => (
                    <li key={h.id}>
                      <button
                        type="button"
                        className="ms-led-secondary"
                        onClick={() => {
                          if (!picked.some((p) => p.id === h.id)) setPicked([...picked, h]);
                          setHits([]);
                          setStudentQ('');
                        }}
                      >
                        {h.name}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              <p className="ms-led-meta">{picked.map((p) => p.name).join(', ') || 'No students selected yet.'}</p>
              <div className="ms-hostel-stack-actions">
                <button type="submit" className="ms-led-primary" disabled={busy}>
                  {busy ? 'Saving…' : 'Save incident'}
                </button>
              </div>
            </form>
          </section>
        ) : null}
      </div>

      <div
        role="tabpanel"
        id="bh-panel-incidents"
        className="ms-bh-tabpanel"
        aria-labelledby="bh-tab-incidents"
        hidden={tab !== 'incidents'}
      >
        {tab === 'incidents' ? (
          <>
            <section className="ms-bh-card" aria-label="Incident list">
              <header className="ms-bh-card__head">
                <div>
                  <p className="ms-bh-card__kicker">Need-to-know</p>
                  <h2>Your incident list</h2>
                </div>
              </header>
              <p className="ms-bh-card__lede">
                Search and open cases you recorded or were assigned. Parents and students do not see incident detail.
              </p>
              <div className="ms-bh-tools">
                <input
                  className="ms-input"
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    setPage(0);
                  }}
                  placeholder="Search title, pupil, or assignee"
                  aria-label="Search incidents"
                />
                <SelectMenu
                  className="ms-input"
                  value={status}
                  aria-label="Incident status"
                  onChange={(v) => {
                    setStatus(v);
                    setPage(0);
                  }}
                  options={[
                    { value: '', label: 'Any status' },
                    { value: 'open', label: 'Open' },
                    { value: 'decided', label: 'Decided' },
                  ]}
                />
              </div>
              {pageRows.length === 0 ? (
                <p className="ms-bh-card__lede">No incidents in your need-to-know list.</p>
              ) : (
                <>
                  <div className="ms-bh-table-wrap ms-table-wrap">
                    <table className="ms-hostel-table">
                      <thead>
                        <tr>
                          <th>When</th>
                          <th>Title</th>
                          <th>Students</th>
                          <th>Assigned</th>
                          <th>Status</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {pageRows.map((i) => (
                          <tr key={i.id}>
                            <td>{i.happenedOn}</td>
                            <td>{i.title}</td>
                            <td>{i.students.map((s) => s.name).join(', ')}</td>
                            <td>{i.assignedName ?? '—'}</td>
                            <td>{i.status}</td>
                            <td>
                              <button type="button" className="ms-led-secondary" onClick={() => void openDetail(i.id)}>
                                Open
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="ms-bh-pager">
                    <button type="button" disabled={page === 0} onClick={() => setPage((n) => Math.max(0, n - 1))}>
                      Previous
                    </button>
                    <span>
                      {visible.length === 0
                        ? '0'
                        : `${page * 10 + 1}–${Math.min(visible.length, page * 10 + pageRows.length)}`}{' '}
                      of {visible.length}
                    </span>
                    <button
                      type="button"
                      disabled={(page + 1) * 10 >= visible.length}
                      onClick={() => setPage((n) => n + 1)}
                    >
                      Next
                    </button>
                  </div>
                </>
              )}
            </section>

            {detail ? (
              <section className="ms-bh-card ms-bh-detail" aria-label="Incident detail">
                <header className="ms-bh-card__head">
                  <div>
                    <p className="ms-bh-card__kicker">{detail.incident.status}</p>
                    <h2>{detail.incident.title}</h2>
                  </div>
                  <button
                    type="button"
                    className="ms-led-secondary"
                    onClick={() => setDetail(null)}
                    aria-label="Close incident detail"
                  >
                    Close
                  </button>
                </header>
                <p className="ms-bh-card__lede">{detail.incident.body}</p>
                <p className="ms-led-meta">
                  {detail.incident.students.map((s) => s.name).join(', ')} · recorded by {detail.incident.createdBy}
                  {detail.incident.assignedName ? ` · assigned to ${detail.incident.assignedName}` : ''}
                </p>
                {admin ? (
                  <form
                    className="ms-hostel-stack"
                    onSubmit={(e) => {
                      e.preventDefault();
                    }}
                  >
                    <TextField
                      id="bh-asg"
                      label="Assign reviewer"
                      value={assigneeQ}
                      onChange={(e) => void searchStaff(e.target.value)}
                      placeholder="Search staff"
                    />
                    {assigneeHits.length > 0 ? (
                      <ul className="ms-bh-pick-list">
                        {assigneeHits.map((h) => (
                          <li key={h.accountId}>
                            <button type="button" className="ms-led-secondary" onClick={() => void assign(h.accountId)}>
                              {h.name}
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </form>
                ) : null}
                {detail.decision ? (
                  <Alert tone="info">
                    Decision: {detail.decision.outcome}
                    {detail.decision.confidentialNotes ? ` · ${detail.decision.confidentialNotes}` : ''}
                  </Alert>
                ) : null}
                {admin && detail.incident.canDecide ? (
                  <form className="ms-hostel-stack" onSubmit={(e) => void decide(e)}>
                    <TextField
                      id="bh-out"
                      label="Decision"
                      value={outcome}
                      onChange={(e) => setOutcome(e.target.value)}
                      required
                    />
                    <label className="ms-field">
                      <span className="ms-label">Confidential staff notes (optional)</span>
                      <textarea className="ms-input" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
                    </label>
                    <div className="ms-hostel-stack-actions">
                      <button type="submit" className="ms-led-primary">
                        Record decision
                      </button>
                    </div>
                  </form>
                ) : null}
                <h3>Follow-up</h3>
                {detail.followups.length === 0 ? <p>No follow-up yet.</p> : null}
                <ul>
                  {detail.followups.map((f) => (
                    <li key={f.id}>
                      {f.body} {f.dueOn ? `(due ${f.dueOn})` : ''} · {f.status}
                      {f.status === 'open' ? (
                        <button type="button" className="ms-led-secondary" onClick={() => void complete(f.id)}>
                          Mark done
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
                <form className="ms-hostel-stack" onSubmit={(e) => void addFollowup(e)}>
                  <TextField
                    id="bh-fu"
                    label="Intervention / follow-up"
                    value={followBody}
                    onChange={(e) => setFollowBody(e.target.value)}
                    required
                  />
                  <label className="ms-field">
                    <span className="ms-label">Due (optional)</span>
                    <input className="ms-input" type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
                  </label>
                  <div className="ms-hostel-stack-actions">
                    <button type="submit" className="ms-led-primary">
                      Add follow-up
                    </button>
                  </div>
                </form>
              </section>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
