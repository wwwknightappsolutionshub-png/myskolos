'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Offering = { offeringId: string; subjectId: string; subjectCode: string; subjectName: string };
type Hidden = {
  id: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  scope: 'term' | 'session' | 'until_unhide';
};
type Card = {
  reportCardId: string;
  studentId: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  status: string;
  issuedAt: string | null;
  subjectCount: number;
  average: number | null;
  classPosition: number | null;
  formTeacherComment: string | null;
  pdfGenerated?: boolean;
};

type Board = {
  className: string;
  yearName: string;
  termName: string;
  academicTermId: string;
  canHideSubjects: boolean;
  canIssue: boolean;
  canDraftComments?: boolean;
  canGeneratePdf?: boolean;
  lastIssuedAt: string | null;
  offerings: Offering[];
  hiddenSubjects: Hidden[];
  cards: Card[];
  review?: {
    sheetId?: string;
    subjectSignedOffAt: string | null;
    formConfirmedAt: string | null;
    locked: boolean;
    canFormReview: boolean;
    canReopen: boolean;
  };
};

function scopeLabel(scope: Hidden['scope']): string {
  if (scope === 'term') return 'this term only';
  if (scope === 'session') return 'this session';
  return 'until unhidden';
}

export function ReportCardBoardClient({
  classId,
  initialTermId,
}: {
  classId: string;
  initialTermId: string;
}) {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState(false);
  const [subjectId, setSubjectId] = useState('');
  const [scope, setScope] = useState<'term' | 'session' | 'until_unhide'>('term');

  const load = useCallback(async () => {
    if (!initialTermId) {
      setError('Choose a term from Report cards first.');
      return;
    }
    const params = new URLSearchParams({ classGroupId: classId, academicTermId: initialTermId });
    const res = await browserApi(`/report-cards/board?${params}`, { method: 'GET', csrf: false });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { message?: string } | null;
      setError(body?.message ?? 'Unable to load class sheets.');
      return;
    }
    setBoard((await res.json()) as Board);
  }, [classId, initialTermId]);

  useEffect(() => {
    void load();
  }, [load]);

  const available = useMemo(() => {
    if (!board) return [];
    const hidden = new Set(board.hiddenSubjects.map((h) => h.subjectId));
    return board.offerings.filter((o) => !hidden.has(o.subjectId));
  }, [board]);

  async function issue() {
    if (!initialTermId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/report-cards/issue', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ classGroupId: classId, academicTermId: initialTermId }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(body?.message ?? 'Could not issue report cards.');
        return;
      }
      await load();
      setMessage('Report cards rebuilt for this class and term.');
    } finally {
      setBusy(false);
    }
  }

  async function classAction(path: string, okMessage: string) {
    if (!initialTermId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(path, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ classGroupId: classId, academicTermId: initialTermId }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(body?.message ?? 'Action failed.');
        return;
      }
      setBoard((await res.json()) as Board);
      setMessage(okMessage);
    } finally {
      setBusy(false);
    }
  }

  async function hideSubject() {
    if (!subjectId || !initialTermId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi('/report-cards/hidden-subjects', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          classGroupId: classId,
          subjectId,
          academicTermId: initialTermId,
          scope,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(body?.message ?? 'Could not hide subject.');
        return;
      }
      setBoard((await res.json()) as Board);
      setModal(false);
      setSubjectId('');
      setMessage('Subject hidden on report cards. Totals change the next time cards are rebuilt.');
    } finally {
      setBusy(false);
    }
  }

  async function unhide(id: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi('/report-cards/hidden-subjects/unhide', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          classGroupId: classId,
          subjectId: id,
          academicTermId: initialTermId,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(body?.message ?? 'Could not restore subject.');
        return;
      }
      setBoard((await res.json()) as Board);
      setMessage('Subject restored. Rebuild cards to put it back into totals.');
    } finally {
      setBusy(false);
    }
  }

  if (!board && !error) return <p className="ms-rc-empty">Loading class sheets…</p>;

  return (
    <div className="ms-rcb">
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert role="status">{message}</Alert> : null}

      {board ? (
        <>
          <header className="ms-rcb-head">
            <div>
              <h2>{board.className}</h2>
              <p>
                {board.termName} · {board.yearName}
                {board.lastIssuedAt
                  ? ` · last issued ${new Date(board.lastIssuedAt).toLocaleString('en-GB')}`
                  : ' · no cards issued yet'}
              </p>
            </div>
            <div className="ms-rcb-toolbar" role="toolbar" aria-label="Class sheet actions">
              <div className="ms-rcb-toolbar-primary">
                {board.canIssue ? (
                  <button type="button" className="ms-btn" disabled={busy} onClick={() => void issue()}>
                    {board.cards.length ? 'Rebuild report cards' : 'Issue class report cards'}
                  </button>
                ) : null}
                {board.canGeneratePdf && board.cards.length > 0 ? (
                  <button
                    type="button"
                    className="ms-btn ms-btn-secondary"
                    disabled={busy}
                    onClick={() => void classAction('/report-cards/pdfs', 'PDFs generated for issued cards.')}
                  >
                    Generate PDFs
                  </button>
                ) : null}
              </div>
              <div className="ms-rcb-toolbar-tools">
                {board.canHideSubjects ? (
                  <button type="button" className="ms-btn ms-btn-ghost" onClick={() => setModal(true)}>
                    Hide a subject
                  </button>
                ) : null}
                {board.review?.canFormReview ? (
                  <button
                    type="button"
                    className="ms-btn ms-btn-ghost"
                    disabled={busy}
                    onClick={() => void classAction('/report-cards/board/form-review', 'Form review recorded for this arm.')}
                  >
                    Form-review arm
                  </button>
                ) : null}
                {board.review?.canReopen ? (
                  <button
                    type="button"
                    className="ms-btn ms-btn-ghost"
                    disabled={busy}
                    onClick={() => void classAction('/report-cards/board/reopen', 'Arm reopened. Sheets can be edited again.')}
                  >
                    Reopen arm
                  </button>
                ) : null}
                {board.canDraftComments ? (
                  <button
                    type="button"
                    className="ms-btn ms-btn-ghost"
                    disabled={busy}
                    onClick={() => void classAction('/report-cards/board/draft-comments', 'Draft comments written. Review then keep or edit.')}
                  >
                    Draft comments
                  </button>
                ) : null}
              </div>
            </div>
          </header>

          <section className="ms-rcb-hidden">
            <h3>Hidden subjects</h3>
            {board.hiddenSubjects.length === 0 ? (
              <p>None. Hide a subject to keep it off these report cards without deleting its scores.</p>
            ) : (
              <ul>
                {board.hiddenSubjects.map((h) => (
                  <li key={h.id}>
                    <span>
                      {h.subjectName} ({scopeLabel(h.scope)})
                    </span>
                    {board.canHideSubjects ? (
                      <button type="button" disabled={busy} onClick={() => void unhide(h.subjectId)}>
                        Unhide
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="ms-rcb-table-wrap">
            <table className="ms-rcb-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Subjects</th>
                  <th>Average</th>
                  <th>Position</th>
                  <th>Status</th>
                  <th>PDF</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {board.cards.length === 0 ? (
                  <tr>
                    <td colSpan={7}>No issued cards for this class and term yet.</td>
                  </tr>
                ) : (
                  board.cards.map((c) => (
                    <tr key={c.studentId}>
                      <td>
                        <strong>
                          {c.familyName} {c.givenName}
                        </strong>
                        <span>{c.admissionNumber}</span>
                      </td>
                      <td>{c.subjectCount}</td>
                      <td>{c.average != null ? `${c.average}%` : '—'}</td>
                      <td>{c.classPosition != null ? c.classPosition : '—'}</td>
                      <td>{c.status}</td>
                      <td>
                        {c.pdfGenerated ? (
                          <a
                            href={`/api/v1/report-cards/${encodeURIComponent(c.studentId)}/pdf?academicTermId=${encodeURIComponent(initialTermId)}`}
                          >
                            Download
                          </a>
                        ) : (
                          'Not generated'
                        )}
                      </td>
                      <td>
                        <Link
                          href={`/app/report-cards/${classId}/${c.studentId}?term=${encodeURIComponent(initialTermId)}`}
                        >
                          View
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {modal && board ? (
        <div className="ms-led-modal-root">
          <button type="button" className="ms-led-modal-backdrop" aria-label="Close" onClick={() => setModal(false)} />
          <div className="ms-led-modal ms-transport-modal" role="dialog" aria-modal="true" aria-labelledby="hide-subj-title">
            <div className="ms-led-modal-head">
              <h2 id="hide-subj-title">Hide a subject</h2>
              <button type="button" className="ms-led-modal-close" onClick={() => setModal(false)}>
                Close
              </button>
            </div>
            <div className="ms-led-modal-body">
              <p>
                Its scores are kept, but it shows on no report card or result and counts in no total or
                position. You can unhide it at any time.
              </p>
              <label className="ms-field">
                <span className="ms-label">Subject</span>
                <select className="ms-input" value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
                  <option value="">Choose a subject</option>
                  {available.map((o) => (
                    <option key={o.subjectId} value={o.subjectId}>
                      {o.subjectName}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ms-field">
                <span className="ms-label">Class arm</span>
                <input className="ms-input" value={board.className} readOnly />
              </label>
              <fieldset className="ms-rcb-scope">
                <legend>How long</legend>
                <label>
                  <input
                    type="radio"
                    name="hide-scope"
                    checked={scope === 'term'}
                    onChange={() => setScope('term')}
                  />
                  This term only
                </label>
                <label>
                  <input
                    type="radio"
                    name="hide-scope"
                    checked={scope === 'session'}
                    onChange={() => setScope('session')}
                  />
                  This session
                </label>
                <label>
                  <input
                    type="radio"
                    name="hide-scope"
                    checked={scope === 'until_unhide'}
                    onChange={() => setScope('until_unhide')}
                  />
                  Until I unhide it
                </label>
              </fieldset>
              <p className="ms-rc-empty">
                The subject leaves results straight away. Totals, averages and positions on report cards
                change the next time the cards are built.
              </p>
              <div className="ms-rcb-actions">
                <button type="button" className="ms-btn ms-btn-secondary" onClick={() => setModal(false)}>
                  Cancel
                </button>
                <button type="button" className="ms-btn" disabled={busy || !subjectId} onClick={() => void hideSubject()}>
                  Hide subject
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
