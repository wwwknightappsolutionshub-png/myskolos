'use client';

import { FormEvent, useState } from 'react';
import { Alert, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { DashBoard } from '@/components/dash/DashLayout';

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

export function BehaviourClient({ admin, incidents: initial }: { admin: boolean; incidents: Incident[] }) {
  const [incidents, setIncidents] = useState(initial);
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

  async function refresh() {
    const res = await browserApi('/behaviour/incidents', { method: 'GET', csrf: false });
    if (res.ok) {
      const data = (await res.json()) as { incidents: Incident[] };
      setIncidents(data.incidents);
    }
  }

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
    <DashBoard
      title="Incidents"
      subtitle="Need-to-know list for people who recorded or were assigned the case. Parents and students do not see incident detail."
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="info">{message}</Alert> : null}
      <form className="ms-hostel-stack" onSubmit={(e) => void recordIncident(e)}>
        <h2>Record an incident</h2>
        <label className="ms-field">
          <span className="ms-label">When</span>
          <input className="ms-input" type="date" value={happenedOn} onChange={(e) => setHappenedOn(e.target.value)} required />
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
          <ul>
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
        <button type="submit" className="ms-led-primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save incident'}
        </button>
      </form>

      <section>
        <h2>Incidents you may see</h2>
        {incidents.length === 0 ? (
          <p>No incidents in your need-to-know list.</p>
        ) : (
          <div className="ms-table-wrap">
            <table className="ms-hostel-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Title</th>
                  <th>Students</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {incidents.map((i) => (
                  <tr key={i.id}>
                    <td>{i.happenedOn}</td>
                    <td>{i.title}</td>
                    <td>{i.students.map((s) => s.name).join(', ')}</td>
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
        )}
      </section>

      {detail ? (
        <section className="ms-desk-panel">
          <h2>
            {detail.incident.title} · {detail.incident.status}
          </h2>
          <p>{detail.incident.body}</p>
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
                <ul>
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
              <TextField id="bh-out" label="Decision" value={outcome} onChange={(e) => setOutcome(e.target.value)} required />
              <label className="ms-field">
                <span className="ms-label">Confidential staff notes (optional)</span>
                <textarea className="ms-input" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
              </label>
              <button type="submit" className="ms-led-primary">
                Record decision
              </button>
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
            <TextField id="bh-fu" label="Intervention / follow-up" value={followBody} onChange={(e) => setFollowBody(e.target.value)} required />
            <label className="ms-field">
              <span className="ms-label">Due (optional)</span>
              <input className="ms-input" type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
            </label>
            <button type="submit" className="ms-led-primary">
              Add follow-up
            </button>
          </form>
        </section>
      ) : null}
    </DashBoard>
  );
}
