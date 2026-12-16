'use client';

import { FormEvent, useMemo, useState } from 'react';
import { Alert, Button, SelectMenu } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import type { EnrolmentBoard } from '../students/enrolment-board';

type Pupil = {
  id: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  status: string;
};

export function ClassDesk({
  canEdit,
  board,
}: {
  canEdit: boolean;
  board: EnrolmentBoard | null;
}) {
  const [q, setQ] = useState('');
  const [stage, setStage] = useState('');
  const [selected, setSelected] = useState('');
  const [pupils, setPupils] = useState<Pupil[]>([]);
  const [pupilId, setPupilId] = useState('');
  const [dest, setDest] = useState('');
  const [on, setOn] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (board?.byClass ?? []).filter((row) => {
      if (stage && row.educationStage !== stage) return false;
      if (!needle) return true;
      return `${row.name} ${row.gradeName ?? ''} ${row.campusName ?? ''} ${row.formTeacher ?? ''}`
        .toLowerCase()
        .includes(needle);
    });
  }, [board, q, stage]);

  async function openClass(classGroupId: string) {
    setSelected(classGroupId);
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const res = await browserApi(
        `/students?classGroupId=${encodeURIComponent(classGroupId)}&status=active&limit=100&sort=name`,
        { method: 'GET', csrf: false },
      );
      if (!res.ok) {
        setError('Class membership could not be loaded.');
        setPupils([]);
        return;
      }
      const data = (await res.json()) as { students: Pupil[] };
      setPupils(data.students);
      setPupilId(data.students[0]?.id ?? '');
    } finally {
      setBusy(false);
    }
  }

  async function reassign(e: FormEvent) {
    e.preventDefault();
    if (!canEdit || !pupilId || !dest || !on) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/students/${pupilId}/transfer-class`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ transferredOn: on, newClassGroupId: dest }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        setError(data.message || 'The class was not changed.');
        return;
      }
      setMessage('Class assignment saved. Earlier attendance and results stay on their original dates.');
      if (selected) await openClass(selected);
    } finally {
      setBusy(false);
    }
  }

  if (!board) {
    return <Alert tone="error">Class figures are unavailable.</Alert>;
  }

  return (
    <section className="ms-classdesk" aria-label="Class management">
      <h2>Classes</h2>
      <p>
        {board.yearName ?? 'Current year'} · {board.activeClasses} active classes. Levels stay KG,
        Primary, JSS, and SSS.
      </p>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert>{message}</Alert> : null}
      <div className="ms-classdesk-tools">
        <label>
          Search
          <input className="ms-input" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <label className="ms-classdesk-level">
          Level
          <SelectMenu
            className="ms-input"
            value={stage}
            onChange={setStage}
            options={[
              { value: '', label: 'All levels' },
              { value: 'KG', label: 'KG' },
              { value: 'PRIMARY', label: 'Primary' },
              { value: 'JSS', label: 'JSS' },
              { value: 'SSS', label: 'SSS' },
              { value: 'OTHER', label: 'Other' },
            ]}
          />
        </label>
      </div>
      <table>
        <thead>
          <tr>
            <th>Level</th>
            <th>Class</th>
            <th>Campus</th>
            <th>Form teacher</th>
            <th>Pupils</th>
            <th>Capacity</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={8}>No classes match.</td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={row.classGroupId}>
                <td>{row.gradeName ?? '—'}</td>
                <td>{row.name}</td>
                <td>{row.campusName ?? '—'}</td>
                <td>{row.formTeacher ?? '—'}</td>
                <td>{row.enrolled}</td>
                <td>{row.capacity ?? '—'}</td>
                <td>{row.status}</td>
                <td>
                  <button type="button" disabled={busy} onClick={() => void openClass(row.classGroupId)}>
                    Pupils
                  </button>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
      {selected ? (
        <form className="ms-classdesk-assign" onSubmit={reassign}>
          <p>
            {pupils.length} active pupil{pupils.length === 1 ? '' : 's'} in this class.
          </p>
          {canEdit ? (
            <>
              <label>
                Pupil
                <SelectMenu className="ms-input" value={pupilId} onChange={setPupilId} options={[...pupils.map((pupil) => ({ value: String(pupil.id), label: `${pupil.admissionNumber} ${pupil.givenName} ${pupil.familyName }` }))]} />
              </label>
              <label>
                New class
                <SelectMenu className="ms-input" value={dest} onChange={setDest} options={[{ value: "", label: "Choose" }, ...(board.byClass ?? [])
                    .filter((row) => row.classGroupId !== selected && row.status === 'active').map((row) => ({ value: String(row.classGroupId), label: row.name }))]} />
              </label>
              <label>
                Date
                <input className="ms-input" type="date" value={on} onChange={(e) => setOn(e.target.value)} required />
              </label>
              <Button type="submit" disabled={busy || pupils.length === 0}>
                Reassign
              </Button>
            </>
          ) : (
            <ul>
              {pupils.map((pupil) => (
                <li key={pupil.id}>
                  <a href={`/app/students/${pupil.id}`}>
                    {pupil.admissionNumber} {pupil.givenName} {pupil.familyName}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </form>
      ) : null}
    </section>
  );
}
