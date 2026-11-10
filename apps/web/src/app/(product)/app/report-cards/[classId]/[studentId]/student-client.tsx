'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Component = { key: string; label: string };
type Subject = {
  offeringId: string;
  subjectName: string;
  subjectCode: string;
  scores?: Record<string, number | null>;
  termPercent: number | null;
  gradeLabel: string | null;
  position?: number | null;
  comment?: string | null;
};

type Card = {
  studentId: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  status: string;
  canComment?: boolean;
  pdfGenerated?: boolean;
  payload?: {
    className?: string;
    termName?: string;
    yearName?: string;
    average?: number | null;
    classPosition?: number | null;
    formTeacherComment?: string | null;
    principalRemark?: string | null;
    components?: Component[];
    subjects?: Subject[];
  };
};

export function ReportCardStudentClient({
  studentId,
  termId,
}: {
  classId: string;
  studentId: string;
  termId: string;
}) {
  const [card, setCard] = useState<Card | null>(null);
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!termId) {
      setError('Missing term.');
      return;
    }
    const params = new URLSearchParams({ academicTermId: termId });
    const res = await browserApi(`/report-cards/${encodeURIComponent(studentId)}?${params}`, {
      method: 'GET',
      csrf: false,
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { message?: string } | null;
      setError(body?.message ?? 'Report card not found. Issue the class cards first.');
      return;
    }
    const data = (await res.json()) as Card;
    setCard(data);
    setComment(data.payload?.formTeacherComment ?? '');
  }, [studentId, termId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function draftComment() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/report-cards/${encodeURIComponent(studentId)}/draft-comment`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ academicTermId: termId }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(body?.message ?? 'Could not draft comment.');
        return;
      }
      const data = (await res.json()) as Card;
      setCard(data);
      setComment(data.payload?.formTeacherComment ?? '');
      setMessage('Draft comment ready. Review it, then Save if you change it.');
    } finally {
      setBusy(false);
    }
  }

  async function generatePdf() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/report-cards/${encodeURIComponent(studentId)}/pdf`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ academicTermId: termId }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(body?.message ?? 'Could not generate PDF.');
        return;
      }
      const data = (await res.json()) as Card;
      setCard(data);
      setMessage('PDF generated.');
    } finally {
      setBusy(false);
    }
  }

  async function saveComment() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/report-cards/${encodeURIComponent(studentId)}/form-comment`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ academicTermId: termId, text: comment }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(body?.message ?? 'Could not save comment.');
        return;
      }
      const data = (await res.json()) as Card;
      setCard(data);
      setComment(data.payload?.formTeacherComment ?? comment);
      setMessage('Form teacher comment saved on the report card.');
    } finally {
      setBusy(false);
    }
  }

  const payload = card?.payload;
  const components = payload?.components ?? [];
  const subjects = payload?.subjects ?? [];

  return (
    <div className="ms-rcs">
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert role="status">{message}</Alert> : null}
      {card ? (
        <>
          <header className="ms-rcs-head">
            <div>
              <h2>
                {card.familyName} {card.givenName}
              </h2>
              <p>
                {card.admissionNumber}
                {payload?.className ? ` · ${payload.className}` : ''}
                {payload?.termName ? ` · ${payload.termName}` : ''}
              </p>
            </div>
            <div className="ms-rcs-actions">
              <span className="ms-rcs-badge">{card.status}</span>
              {card.pdfGenerated ? (
                <a
                  className="ms-btn ms-btn-secondary"
                  href={`/api/v1/report-cards/${encodeURIComponent(studentId)}/pdf?academicTermId=${encodeURIComponent(termId)}`}
                >
                  Download PDF
                </a>
              ) : (
                <button
                  type="button"
                  className="ms-btn"
                  disabled={busy}
                  onClick={() => void generatePdf()}
                >
                  Generate PDF
                </button>
              )}
            </div>
          </header>

          <div className="ms-rcb-table-wrap">
            <table className="ms-rcb-table">
              <thead>
                <tr>
                  <th>Subject</th>
                  {components.map((c) => (
                    <th key={c.key}>{c.label}</th>
                  ))}
                  <th>Total</th>
                  <th>Grade</th>
                  <th>Position</th>
                  <th>Comment</th>
                </tr>
              </thead>
              <tbody>
                {subjects.map((s) => (
                  <tr key={s.offeringId || s.subjectCode}>
                    <td>{s.subjectName}</td>
                    {components.map((c) => (
                      <td key={c.key}>{s.scores?.[c.key] ?? '—'}</td>
                    ))}
                    <td>{s.termPercent ?? '—'}</td>
                    <td>{s.gradeLabel ?? '—'}</td>
                    <td>{s.position ?? '—'}</td>
                    <td>{s.comment ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="ms-rcs-stats">
            <div>
              <span>Subjects</span>
              <strong>{subjects.length}</strong>
            </div>
            <div>
              <span>Average</span>
              <strong>{payload?.average != null ? `${payload.average}%` : '—'}</strong>
            </div>
            <div>
              <span>Position in class</span>
              <strong>{payload?.classPosition ?? '—'}</strong>
            </div>
          </div>

          <section className="ms-rcs-comment">
            <h3>Form teacher’s comment</h3>
            <textarea
              className="ms-input"
              rows={4}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              disabled={!card.canComment}
              maxLength={2000}
            />
            {card.canComment ? (
              <div className="ms-rcb-actions">
                <button type="button" className="ms-btn ms-btn-secondary" disabled={busy} onClick={() => void draftComment()}>
                  Draft comments
                </button>
                <button type="button" className="ms-btn" disabled={busy || !comment.trim()} onClick={() => void saveComment()}>
                  Save
                </button>
              </div>
            ) : null}
          </section>

          <section className="ms-rcs-comment">
            <h3>Principal’s remark</h3>
            <p>{payload?.principalRemark?.trim() || 'Not yet written'}</p>
          </section>
        </>
      ) : null}
    </div>
  );
}
