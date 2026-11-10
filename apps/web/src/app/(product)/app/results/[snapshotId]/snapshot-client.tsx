'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Alert, Button, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Payload = {
  policyId: string;
  policyApproval: string;
  aggregatesAvailable: boolean;
  termTotal: number | null;
  gradeLabel: string | null;
  student: { id?: string; admissionNumber: string; givenName: string; familyName: string };
  enrolment: { className: string };
  offering: { subjectCode: string; subjectName: string };
  academicYear: { id?: string; name: string };
  commentText?: string | null;
  academicTerm: { name: string; startsOn: string; endsOn: string };
  assessments: Array<{
    assessmentId: string;
    title: string;
    assessmentType: string;
    maxScore: number;
    score: number | null;
    missing: boolean;
    weight?: number | null;
  }>;
};

type Snapshot = {
  id: string;
  versionNo: number;
  status: string;
  completeness: string;
  missingCount: number;
  enteredCount: number;
  assessmentCount: number;
  termTotal: number | null;
  gradeLabel: string | null;
  commentText?: string | null;
  studentId?: string;
  academicYearId?: string;
  generatedAt: string;
  payload: Payload;
};

export function SnapshotClient({
  initial,
  history: initialHistory,
  canApprove,
}: {
  initial: Snapshot;
  history: Snapshot[];
  canApprove: boolean;
}) {
  const [snapshot, setSnapshot] = useState(initial);
  const [history, setHistory] = useState(initialHistory);
  const [reason, setReason] = useState('Corrected source score after review');
  const [comment, setComment] = useState(initial.commentText ?? initial.payload.commentText ?? '');
  const [transcriptId, setTranscriptId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    setHydrated(true);
  }, []);

  async function refresh(id: string) {
    const [one, hist] = await Promise.all([
      browserApi(`/results/${id}`, { method: 'GET', csrf: false }),
      browserApi(`/results/${id}/history`, { method: 'GET', csrf: false }),
    ]);
    if (one.ok) {
      const data = (await one.json()) as { snapshot: Snapshot };
      setSnapshot(data.snapshot);
    }
    if (hist.ok) {
      const data = (await hist.json()) as { snapshots: Snapshot[] };
      setHistory(data.snapshots);
    }
  }

  async function post(path: string, body?: unknown) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(path, {
        method: 'POST',
        csrf: true,
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (!res.ok) {
        setError('The result action was not applied.');
        return;
      }
      const data = (await res.json()) as { snapshot: Snapshot };
      setMessage(`Snapshot is now ${data.snapshot.status}.`);
      await refresh(data.snapshot.id);
    } finally {
      setBusy(false);
    }
  }

  async function supersede(e: FormEvent) {
    e.preventDefault();
    await post(`/results/${snapshot.id}/supersede`, { reason });
  }

  const p = snapshot.payload;

  return (
    <div style={{ display: 'grid', gap: '1.25rem' }}>
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert role="status">{message}</Alert> : null}

      <article className="ms-card" aria-labelledby="rep-card">
        <h2 id="rep-card" style={{ marginTop: 0, color: 'var(--ms-blue)' }}>
          Report card snapshot
        </h2>
        <p>
          {p.student.givenName} {p.student.familyName} · {p.student.admissionNumber}
        </p>
        <p style={{ color: 'var(--ms-muted)' }}>
          {p.enrolment.className} / {p.offering.subjectCode} {p.offering.subjectName} ·{' '}
          {p.academicYear.name} · {p.academicTerm.name} ({p.academicTerm.startsOn}–
          {p.academicTerm.endsOn})
        </p>
        <p>
          Version {snapshot.versionNo} · {snapshot.status} · {snapshot.completeness} · generated{' '}
          {snapshot.generatedAt.slice(0, 10)}
        </p>
        <p style={{ color: 'var(--ms-muted)' }}>
          Policy {p.policyId} ({p.policyApproval}). Term total:{' '}
          {p.termTotal == null ? 'unavailable' : p.termTotal}. Grade:{' '}
          {p.gradeLabel ?? 'unavailable'}.
        </p>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <caption className="ms-label">Frozen assessment scores</caption>
          <thead>
            <tr>
              <th scope="col" style={{ textAlign: 'left' }}>
                Assessment
              </th>
              <th scope="col" style={{ textAlign: 'left' }}>
                Type
              </th>
              <th scope="col" style={{ textAlign: 'right' }}>
                Score
              </th>
              <th scope="col" style={{ textAlign: 'right' }}>
                Weight
              </th>
              <th scope="col" style={{ textAlign: 'right' }}>
                Maximum
              </th>
            </tr>
          </thead>
          <tbody>
            {p.assessments.map((a) => (
              <tr key={a.assessmentId}>
                <td>{a.title}</td>
                <td>{a.assessmentType}</td>
                <td style={{ textAlign: 'right' }}>{a.missing ? 'Missing' : a.score}</td>
                <td style={{ textAlign: 'right' }}>{a.weight ?? '—'}</td>
                <td style={{ textAlign: 'right' }}>{a.maxScore}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          <Button type="button" onClick={() => window.print()}>
            Print snapshot
          </Button>
        </p>
      </article>

      {canApprove ? (
        <section
          className="ms-card"
          aria-labelledby="res-actions"
          data-hydrated={hydrated ? 'true' : 'false'}
        >
          <h2 id="res-actions" style={{ marginTop: 0, color: 'var(--ms-blue)' }}>
            Lifecycle
          </h2>
          {snapshot.status === 'draft' ? (
            <>
              <TextField
                id="res-comment"
                label="Teacher comment"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                disabled={busy}
              />
              <Button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError(null);
                  try {
                    const res = await browserApi(`/results/${snapshot.id}/comment`, {
                      method: 'PATCH',
                      csrf: true,
                      body: JSON.stringify({ commentText: comment }),
                    });
                    if (!res.ok) {
                      setError('Comment was not saved.');
                      return;
                    }
                    setMessage('Comment saved on this draft.');
                    await refresh(snapshot.id);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Save comment
              </Button>
              <Button
                type="button"
                disabled={busy}
                onClick={() => post(`/results/${snapshot.id}/finalize`)}
              >
                Finalize snapshot
              </Button>
            </>
          ) : null}
          {snapshot.status === 'finalized' ? (
            <Button
              type="button"
              disabled={busy}
              onClick={() => post(`/results/${snapshot.id}/publish`)}
            >
              Publish snapshot
            </Button>
          ) : null}
          {snapshot.status === 'finalized' || snapshot.status === 'published' ? (
            <form onSubmit={supersede} style={{ marginTop: '1rem' }}>
              <TextField
                id="res-reason"
                label="Correction reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
                disabled={busy}
              />
              <Button type="submit" disabled={busy}>
                Generate corrected version
              </Button>
            </form>
          ) : null}
          {snapshot.status === 'published' ? (
            <div style={{ marginTop: '1rem' }}>
              <Button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError(null);
                  try {
                    const yearId = snapshot.academicYearId ?? p.academicYear.id;
                    const studentId = snapshot.studentId ?? (p.student as { id?: string }).id;
                    if (!yearId || !studentId) {
                      setError('Student or year missing on this snapshot.');
                      return;
                    }
                    const res = await browserApi('/results/transcripts', {
                      method: 'POST',
                      csrf: true,
                      body: JSON.stringify({
                        studentId,
                        academicYearId: yearId,
                        commentText: comment || p.commentText,
                      }),
                    });
                    if (!res.ok) {
                      const data = (await res.json().catch(() => ({}))) as { message?: string };
                      setError(data.message ?? 'Transcript was not issued.');
                      return;
                    }
                    const data = (await res.json()) as { transcript: { id: string } };
                    setTranscriptId(data.transcript.id);
                    setMessage('School-local transcript issued.');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Issue year transcript
              </Button>
              {transcriptId ? (
                <p>
                  <a href={`/api/v1/results/transcripts/${transcriptId}/pdf`}>Download transcript PDF</a>
                </p>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : (
        <p style={{ color: 'var(--ms-muted)' }}>
          Only school administrators can finalize, publish or supersede snapshots.
        </p>
      )}

      <section className="ms-card" aria-labelledby="res-hist">
        <h2 id="res-hist" style={{ marginTop: 0, color: 'var(--ms-blue)' }}>
          Snapshot history
        </h2>
        <ul>
          {history.map((h) => (
            <li key={h.id}>
              <a href={`/app/results/${h.id}`}>
                v{h.versionNo} · {h.status}
              </a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
