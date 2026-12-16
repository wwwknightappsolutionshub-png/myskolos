'use client';

import { FormEvent, useId, useState } from 'react';
import { Alert, SelectMenu } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { LearningLibraryShell } from '@/components/dash/LearningLibraryShell';

type Paper = {
  id: string;
  classGroupId: string;
  className: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  title: string;
  timeAllowedMinutes: number;
  versionCount: number;
  gradebookColumnKey: string | null;
  status: string;
  questionCount: number;
  totalMarks: number;
  createdByName: string;
  createdAt: string;
  mine: boolean;
};

type PaperDetail = Paper & {
  questions: Array<{
    id: string;
    questionId: string;
    sortOrder: number;
    marks: number;
    topic: string;
    stem: string;
    correctOption: string;
  }>;
};

type ApprovedQ = {
  id: string;
  topic: string;
  stem: string;
};

export function ExamPageClient({
  isAdmin,
  classes,
  subjects,
  years,
  gradebookColumns,
  initialPapers,
}: {
  isAdmin: boolean;
  classes: Array<{ id: string; name: string; academicYearId: string }>;
  subjects: Array<{ id: string; code: string; name: string }>;
  years: Array<{ id: string; name: string }>;
  gradebookColumns: Array<{ key: string; label: string }>;
  initialPapers: Paper[];
}) {
  const uid = useId();
  const [papers, setPapers] = useState(initialPapers);
  const [classGroupId, setClassGroupId] = useState(classes[0]?.id ?? '');
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [timeAllowed, setTimeAllowed] = useState(90);
  const [versionCount, setVersionCount] = useState(1);
  const [gradebookKey, setGradebookKey] = useState(
    gradebookColumns.find((c) => c.key === 'exam')?.key ?? gradebookColumns[0]?.key ?? '',
  );
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<PaperDetail | null>(null);
  const [approved, setApproved] = useState<ApprovedQ[]>([]);
  const [pickQuestionId, setPickQuestionId] = useState('');

  const yearId = classes.find((c) => c.id === classGroupId)?.academicYearId ?? years[0]?.id ?? '';

  async function refresh() {
    const res = await browserApi('/exam-papers', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as { papers: Paper[] };
    setPapers(data.papers);
  }

  async function startPaper(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/exam-papers', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          classGroupId,
          subjectId,
          academicYearId: yearId || null,
          title,
          timeAllowedMinutes: timeAllowed,
          versionCount,
          gradebookColumnKey: gradebookKey || null,
        }),
      });
      const data = (await res.json()) as { paper?: Paper; message?: string; code?: string };
      if (!res.ok || !data.paper) {
        setError(data.message ?? data.code ?? 'Paper was not started.');
        return;
      }
      setMessage('Draft paper started. Add approved questions from the archive.');
      setTitle('');
      await refresh();
      await openPaper(data.paper.id);
    } finally {
      setBusy(false);
    }
  }

  async function openPaper(id: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi(`/exam-papers/${id}`, { method: 'GET', csrf: false });
      if (!res.ok) {
        setError('Could not open paper.');
        return;
      }
      const data = (await res.json()) as { paper: PaperDetail };
      setOpen(data.paper);
      const qRes = await browserApi(
        `/question-archive?classGroupId=${encodeURIComponent(data.paper.classGroupId)}&subjectId=${encodeURIComponent(data.paper.subjectId)}&status=approved`,
        { method: 'GET', csrf: false },
      );
      if (qRes.ok) {
        const qData = (await qRes.json()) as { questions: ApprovedQ[] };
        const used = new Set(data.paper.questions.map((x) => x.questionId));
        const available = qData.questions.filter((q) => !used.has(q.id));
        setApproved(available);
        setPickQuestionId(available[0]?.id ?? '');
      }
    } finally {
      setBusy(false);
    }
  }

  async function addQuestion() {
    if (!open || !pickQuestionId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/exam-papers/${open.id}/questions`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ questionId: pickQuestionId, marks: 1 }),
      });
      const data = (await res.json()) as { paper?: PaperDetail; message?: string; code?: string };
      if (!res.ok || !data.paper) {
        setError(data.message ?? data.code ?? 'Could not add question.');
        return;
      }
      setOpen(data.paper);
      setMessage('Question added.');
      await refresh();
      const used = new Set(data.paper.questions.map((x) => x.questionId));
      const available = approved.filter((q) => !used.has(q.id));
      setApproved(available);
      setPickQuestionId(available[0]?.id ?? '');
    } finally {
      setBusy(false);
    }
  }

  async function finalize() {
    if (!open) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/exam-papers/${open.id}/finalize`, {
        method: 'POST',
        csrf: true,
      });
      const data = (await res.json()) as { paper?: PaperDetail; message?: string; code?: string };
      if (!res.ok || !data.paper) {
        setError(data.message ?? data.code ?? 'Could not finalise.');
        return;
      }
      setOpen(data.paper);
      setMessage('Paper finalised.');
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <LearningLibraryShell
      title="Exam Page"
      lede="Set a paper from your approved Questions Archive items, finalise it, then print or export later — with up to four version shells (A–D). Online CBT delivery is not available yet."
    >
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert role="status">{message}</Alert> : null}

      <section className="ms-tsch-composer" aria-labelledby={`${uid}-start`}>
        <h2 id={`${uid}-start`} className="ms-tsch-section-title">
          Start a paper
        </h2>
        <form className="ms-tsch-form" onSubmit={startPaper}>
          <div className="ms-tsch-pair">
            <label className="ms-label" htmlFor={`${uid}-class`}>
              Class
              <SelectMenu id={`${uid}-class`} className="ms-input" value={classGroupId} onChange={setClassGroupId} required options={[{ value: "", label: "Choose a class..." }, ...classes.map((c) => ({ value: String(c.id), label: c.name }))]} />
            </label>
            <label className="ms-label" htmlFor={`${uid}-subject`}>
              Subject
              <SelectMenu id={`${uid}-subject`} className="ms-input" value={subjectId} onChange={setSubjectId} required options={[{ value: "", label: "Choose a subject..." }, ...subjects.map((s) => ({ value: String(s.id), label: `${s.code} — ${s.name }` }))]} />
            </label>
          </div>
          <label className="ms-label" htmlFor={`${uid}-title`}>
            Title
            <input
              id={`${uid}-title`}
              className="ms-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. First Term Examination"
              required
            />
          </label>
          <div className="ms-tsch-triple">
            <label className="ms-label" htmlFor={`${uid}-time`}>
              Time allowed (minutes)
              <input
                id={`${uid}-time`}
                className="ms-input"
                type="number"
                min={5}
                max={600}
                value={timeAllowed}
                onChange={(e) => setTimeAllowed(Number(e.target.value))}
              />
            </label>
            <label className="ms-label" htmlFor={`${uid}-ver`}>
              Versions
              <SelectMenu id={`${uid}-ver`} className="ms-input" value={String(versionCount)} onChange={(v) => setVersionCount(Number(v))} options={[{ value: String(1), label: "One (A)" }, { value: String(2), label: "Two (A–B)" }, { value: String(3), label: "Three (A–C)" }, { value: String(4), label: "Four (A–D)" }]} />
            </label>
            <label className="ms-label" htmlFor={`${uid}-gb`}>
              Gradebook column
              <SelectMenu id={`${uid}-gb`} className="ms-input" value={gradebookKey} onChange={setGradebookKey} options={[...gradebookColumns.map((c) => ({ value: String(c.key), label: c.label }))]} />
            </label>
          </div>
          <p className="ms-tsch-hint">
            Once the paper is final, its total marks can inform the “Out of” value for the linked
            gradebook column.
          </p>
          <div className="ms-tsch-actions">
            <button type="submit" className="ms-tsch-primary" disabled={busy}>
              + Start paper
            </button>
          </div>
        </form>
      </section>

      <section className="ms-tsch-library" aria-labelledby={`${uid}-papers`}>
        <div className="ms-tsch-library-head">
          <h2 id={`${uid}-papers`}>Papers</h2>
        </div>
        {papers.length === 0 ? (
          <div className="ms-tsch-empty">No papers yet.</div>
        ) : (
          <ul className="ms-tsch-shelf">
            {papers.map((p) => (
              <li key={p.id}>
                <button type="button" className="ms-tsch-card" onClick={() => void openPaper(p.id)}>
                  <span className="ms-tsch-card-title">{p.title}</span>
                  <span className="ms-tsch-card-meta">
                    {p.className} · {p.subjectCode} · {p.questionCount} Q · {p.totalMarks} marks ·{' '}
                    {p.timeAllowedMinutes} min
                  </span>
                  <span className={`ms-tsch-status ms-tsch-status-${p.status}`}>{p.status}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {open ? (
        <section className="ms-tsch-reader" aria-label="Paper detail">
          <div className="ms-tsch-reader-head">
            <div>
              <h3>{open.title}</h3>
              <p className="ms-tsch-card-meta">
                {open.className} · {open.subjectName} · versions {open.versionCount} ·{' '}
                {open.status}
              </p>
            </div>
            <button type="button" className="ms-tsch-ghost" onClick={() => setOpen(null)}>
              Close
            </button>
          </div>

          {open.status === 'draft' ? (
            <div className="ms-tsch-form">
              <label className="ms-label" htmlFor={`${uid}-pick`}>
                Add approved question from Questions Archive
                <SelectMenu id={`${uid}-pick`} className="ms-input" value={pickQuestionId} onChange={setPickQuestionId} options={[{ value: "", label: approved.length ? 'Choose a question...' : 'No approved questions available' }, ...approved.map((q) => ({ value: String(q.id), label: `${q.topic} — ${q.stem.slice(0, 60) }` }))]} />
              </label>
              <div className="ms-tsch-actions">
                <button
                  type="button"
                  className="ms-tsch-primary"
                  disabled={busy || !pickQuestionId}
                  onClick={() => void addQuestion()}
                >
                  Add question
                </button>
                {(isAdmin || open.mine) && (
                  <button
                    type="button"
                    className="ms-tsch-ghost"
                    disabled={busy}
                    onClick={() => void finalize()}
                  >
                    Finalise paper
                  </button>
                )}
              </div>
            </div>
          ) : null}

          {open.questions.length === 0 ? (
            <p className="ms-tsch-hint">No questions on this paper yet.</p>
          ) : (
            <ol className="ms-tsch-paper-qs">
              {open.questions.map((q) => (
                <li key={q.id}>
                  <strong>
                    {q.sortOrder}. ({q.marks}) {q.topic}
                  </strong>
                  <div>{q.stem}</div>
                </li>
              ))}
            </ol>
          )}
        </section>
      ) : null}
    </LearningLibraryShell>
  );
}
