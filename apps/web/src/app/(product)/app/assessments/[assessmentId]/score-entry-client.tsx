'use client';

import { FormEvent, useEffect, useId, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Pupil = {
  studentId: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  score: number | null;
};

export function ScoreEntryClient({
  assessmentId,
  maxScore,
  status,
  canEdit,
  pupils: initialPupils,
  entered: initialEntered,
  missing: initialMissing,
}: {
  assessmentId: string;
  maxScore: number;
  status: string;
  canEdit: boolean;
  pupils: Pupil[];
  entered: number;
  missing: number;
}) {
  const uid = useId();
  const [pupils, setPupils] = useState(initialPupils);
  const [marks, setMarks] = useState<Record<string, string>>(() => {
    const next: Record<string, string> = {};
    for (const p of initialPupils) next[p.studentId] = p.score == null ? '' : String(p.score);
    return next;
  });
  const [entered, setEntered] = useState(initialEntered);
  const [missing, setMissing] = useState(initialMissing);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    setHydrated(true);
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    const records = Object.entries(marks)
      .filter(([, value]) => value !== '')
      .map(([studentId, value]) => ({ studentId, score: Number(value) }));
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/assessments/${assessmentId}/scores`, {
        method: 'PUT',
        csrf: true,
        body: JSON.stringify({ records }),
      });
      if (!res.ok) {
        setError('Scores were not saved. No partial update was applied.');
        return;
      }
      const data = (await res.json()) as {
        pupils: Pupil[];
        entered: number;
        missing: number;
      };
      setPupils(data.pupils);
      setEntered(data.entered);
      setMissing(data.missing);
      const next: Record<string, string> = {};
      for (const p of data.pupils) next[p.studentId] = p.score == null ? '' : String(p.score);
      setMarks(next);
      setMessage('Scores saved.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ms-asm">
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert role="status">{message}</Alert> : null}

      <div className="ms-asm-summary">
        <div className="ms-asm-summary-main">
          <p className="ms-asm-summary-kicker">Score book</p>
          <h3>
            Entered {entered}
            <span className="ms-asm-dot">·</span>
            Missing {missing}
            <span className="ms-asm-dot">·</span>
            Max {maxScore}
          </h3>
          <p className="ms-asm-hint">
            Status: {status}. Leave a cell empty to keep the mark missing (not zero).
          </p>
        </div>
      </div>

      {pupils.length === 0 ? (
        <div className="ms-asm-empty">
          <p>No enrolled students for this class and term</p>
          <span>Enrol pupils first, then return to enter scores.</span>
        </div>
      ) : (
        <form
          className="ms-asm-scorebook"
          onSubmit={save}
          method="post"
          data-hydrated={hydrated ? 'true' : 'false'}
        >
          <div className="ms-asm-table-wrap">
            <table className="ms-asm-table">
              <thead>
                <tr>
                  <th scope="col">Pupil</th>
                  <th scope="col">Admission</th>
                  <th scope="col">Score</th>
                  <th scope="col">State</th>
                </tr>
              </thead>
              <tbody>
                {pupils.map((p) => {
                  const current = marks[p.studentId] ?? '';
                  const saved = p.score;
                  const dirty =
                    current !== '' && (saved == null || Number(current) !== Number(saved));
                  const state =
                    current === '' ? 'Missing' : dirty ? 'Unsaved' : 'Saved';
                  return (
                    <tr key={p.studentId}>
                      <td>
                        <a className="ms-asm-pupil" href={`/app/students/${p.studentId}`}>
                          {p.givenName} {p.familyName}
                        </a>
                      </td>
                      <td className="ms-asm-num">{p.admissionNumber}</td>
                      <td>
                        <label className="ms-asm-sr" htmlFor={`${uid}-${p.studentId}`}>
                          Score for {p.givenName} {p.familyName}
                        </label>
                        <input
                          id={`${uid}-${p.studentId}`}
                          className="ms-input ms-asm-score-input"
                          type="number"
                          min={0}
                          max={maxScore}
                          step="0.01"
                          value={current}
                          disabled={busy || !canEdit}
                          onChange={(e) =>
                            setMarks((prev) => ({ ...prev, [p.studentId]: e.target.value }))
                          }
                        />
                      </td>
                      <td>
                        <span
                          className={`ms-asm-mark-state ms-asm-mark-state-${state.toLowerCase()}`}
                        >
                          {state}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {canEdit ? (
            <div className="ms-asm-create-actions">
              <button type="submit" className="ms-asm-btn-primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save scores'}
              </button>
            </div>
          ) : (
            <p className="ms-asm-footnote">Score entry is available when the assessment is open.</p>
          )}
        </form>
      )}
    </div>
  );
}
