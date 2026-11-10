'use client';

import { FormEvent, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { DashBoard } from '@/components/dash/DashLayout';

type Paper = {
  id: string;
  title: string;
  classGroupId: string;
  className: string;
  durationMinutes: number;
};
type Exam = {
  id: string;
  paperTitle: string;
  className: string;
  subjectName: string;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  status: string;
  canManage: boolean;
};
type Question = {
  questionId: string;
  sortOrder: number;
  marks: number;
  stem: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  selectedOption: string | null;
  correctOption?: string;
};
type Attempt = {
  id: string;
  status: string;
  remainingSeconds: number;
  score: number | null;
  maxScore: number | null;
  questions: Question[];
};

function toLocalInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function CbtClient({
  role,
  exams: initialExams,
  papers,
}: {
  role: 'staff' | 'student';
  exams: Exam[];
  papers: Paper[];
}) {
  const [exams, setExams] = useState(initialExams);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [paperId, setPaperId] = useState(papers[0]?.id ?? '');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [attempts, setAttempts] = useState<
    Array<{ id: string; studentName: string; status: string; score: number | null; maxScore: number | null }>
  >([]);

  async function refresh() {
    const res = await browserApi('/cbt/exams', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as { exams: Exam[] };
    setExams(data.exams);
  }

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await browserApi('/cbt/exams', {
      method: 'POST',
      csrf: true,
      body: JSON.stringify({
        examPaperId: paperId,
        startsAt: new Date(startsAt).toISOString(),
        endsAt: new Date(endsAt).toISOString(),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
    setBusy(false);
    if (!res.ok) {
      setError(data.message ?? data.code ?? 'Exam was not scheduled.');
      return;
    }
    setMessage('Draft exam saved. Publish when the class should sit it.');
    await refresh();
  }

  async function setStatus(id: string, action: 'publish' | 'close') {
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await browserApi(`/cbt/exams/${id}/${action}`, { method: 'POST', csrf: true, body: '{}' });
    const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
    setBusy(false);
    if (!res.ok) {
      setError(data.message ?? data.code ?? 'Status was not changed.');
      return;
    }
    setMessage(action === 'publish' ? 'Published. Enrolled students can start in the window.' : 'Closed.');
    await refresh();
  }

  async function viewAttempts(id: string) {
    setBusy(true);
    setError(null);
    const res = await browserApi(`/cbt/exams/${id}`, { method: 'GET', csrf: false });
    const data = (await res.json().catch(() => ({}))) as {
      attempts?: typeof attempts;
      message?: string;
      code?: string;
    };
    setBusy(false);
    if (!res.ok) {
      setError(data.message ?? data.code ?? 'Unable to load attempts.');
      return;
    }
    setAttempts(data.attempts ?? []);
  }

  async function startExam(id: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await browserApi(`/cbt/exams/${id}/start`, { method: 'POST', csrf: true, body: '{}' });
    const data = (await res.json().catch(() => ({}))) as {
      attempt?: Attempt;
      message?: string;
      code?: string;
    };
    setBusy(false);
    if (!res.ok || !data.attempt) {
      setError(data.message ?? data.code ?? 'Could not start the exam.');
      return;
    }
    setAttempt(data.attempt);
  }

  async function saveAnswers() {
    if (!attempt) return;
    setBusy(true);
    setError(null);
    const answers = attempt.questions
      .filter((q) => q.selectedOption)
      .map((q) => ({ questionId: q.questionId, selectedOption: q.selectedOption }));
    if (answers.length === 0) {
      setBusy(false);
      setError('Select at least one answer before saving.');
      return;
    }
    const res = await browserApi(`/cbt/attempts/${attempt.id}/answers`, {
      method: 'PUT',
      csrf: true,
      body: JSON.stringify({ answers }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      attempt?: Attempt;
      message?: string;
      code?: string;
    };
    setBusy(false);
    if (!res.ok || !data.attempt) {
      setError(data.message ?? data.code ?? 'Answers were not saved.');
      return;
    }
    setAttempt(data.attempt);
    setMessage('Answers saved on the server.');
  }

  async function submitExam() {
    if (!attempt) return;
    setBusy(true);
    setError(null);
    const res = await browserApi(`/cbt/attempts/${attempt.id}/submit`, {
      method: 'POST',
      csrf: true,
      body: '{}',
    });
    const data = (await res.json().catch(() => ({}))) as {
      attempt?: Attempt;
      message?: string;
      code?: string;
    };
    setBusy(false);
    if (!res.ok || !data.attempt) {
      setError(data.message ?? data.code ?? 'Submit failed.');
      return;
    }
    setAttempt(data.attempt);
    setMessage(
      data.attempt.score != null
        ? `Submitted. Score ${data.attempt.score} / ${data.attempt.maxScore}.`
        : 'Submitted.',
    );
  }

  function pickOption(questionId: string, selectedOption: string) {
    setAttempt((cur) =>
      cur
        ? {
            ...cur,
            questions: cur.questions.map((q) =>
              q.questionId === questionId ? { ...q, selectedOption } : q,
            ),
          }
        : cur,
    );
  }

  if (role === 'student' && attempt) {
    return (
      <DashBoard
        title="Sitting exam"
        subtitle={
          attempt.status === 'in_progress'
            ? `Server time remaining: ${attempt.remainingSeconds}s. Answers save on the school server.`
            : `Status: ${attempt.status}`
        }
      >
        {error ? <Alert tone="error">{error}</Alert> : null}
        {message ? <Alert tone="info">{message}</Alert> : null}
        {attempt.questions.map((q) => (
          <fieldset key={q.questionId} className="ms-led-form" disabled={busy || attempt.status !== 'in_progress'}>
            <legend className="ms-led-h">
              {q.sortOrder}. {q.stem} ({q.marks})
            </legend>
            {(['A', 'B', 'C', 'D'] as const).map((opt) => (
              <label key={opt} className="ms-label">
                <input
                  type="radio"
                  name={q.questionId}
                  checked={q.selectedOption === opt}
                  onChange={() => pickOption(q.questionId, opt)}
                />{' '}
                {opt}.{' '}
                {opt === 'A' ? q.optionA : opt === 'B' ? q.optionB : opt === 'C' ? q.optionC : q.optionD}
                {q.correctOption && attempt.status !== 'in_progress'
                  ? q.correctOption === opt
                    ? ' (correct)'
                    : ''
                  : null}
              </label>
            ))}
          </fieldset>
        ))}
        {attempt.status === 'in_progress' ? (
          <>
            <button type="button" className="ms-led-secondary" disabled={busy} onClick={() => void saveAnswers()}>
              Save answers
            </button>{' '}
            <button type="button" className="ms-led-primary" disabled={busy} onClick={() => void submitExam()}>
              Submit
            </button>
          </>
        ) : (
          <p>
            Score {attempt.score ?? '—'} / {attempt.maxScore ?? '—'}.
          </p>
        )}
        <button type="button" className="ms-led-secondary" disabled={busy} onClick={() => setAttempt(null)}>
          Back to list
        </button>
      </DashBoard>
    );
  }

  return (
    <DashBoard
      title="CBT"
      subtitle={
        role === 'staff'
          ? 'Schedule a final paper. Students sit only in the published window. One attempt per student; reconnect resumes it.'
          : 'Published tests for your enrolled class. The remaining time comes from the school server, not this browser.'
      }
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="info">{message}</Alert> : null}
      {role === 'staff' ? (
        papers.length === 0 ? (
          <p>Finalise an exam paper first, then schedule it here.</p>
        ) : (
          <form className="ms-led-form" onSubmit={(e) => void onCreate(e)}>
            <h3 className="ms-led-h">Schedule exam</h3>
            <label className="ms-label" htmlFor="cbt-paper">
              Final paper
              <select
                id="cbt-paper"
                className="ms-input"
                value={paperId}
                disabled={busy}
                onChange={(e) => setPaperId(e.target.value)}
              >
                {papers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.className} — {p.title} ({p.durationMinutes} min)
                  </option>
                ))}
              </select>
            </label>
            <label className="ms-label" htmlFor="cbt-start">
              Starts
              <input
                id="cbt-start"
                className="ms-input"
                type="datetime-local"
                value={startsAt}
                required
                disabled={busy}
                onChange={(e) => setStartsAt(e.target.value)}
              />
            </label>
            <label className="ms-label" htmlFor="cbt-end">
              Ends
              <input
                id="cbt-end"
                className="ms-input"
                type="datetime-local"
                value={endsAt}
                required
                disabled={busy}
                onChange={(e) => setEndsAt(e.target.value)}
              />
            </label>
            <button type="submit" className="ms-led-primary" disabled={busy}>
              Save draft
            </button>
          </form>
        )
      ) : null}
      {exams.length === 0 ? (
        <p>{role === 'staff' ? 'No CBT exams scheduled yet.' : 'No published CBT exams for your class.'}</p>
      ) : (
        <div className="ms-plat-table-wrap">
          <table className="ms-plat-table">
            <thead>
              <tr>
                <th scope="col">Paper</th>
                <th scope="col">Class</th>
                <th scope="col">Window</th>
                <th scope="col">Status</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {exams.map((ex) => (
                <tr key={ex.id}>
                  <td>
                    {ex.paperTitle} ({ex.subjectName})
                  </td>
                  <td>{ex.className}</td>
                  <td>
                    {toLocalInput(ex.startsAt).replace('T', ' ')} – {toLocalInput(ex.endsAt).replace('T', ' ')} (
                    {ex.durationMinutes} min)
                  </td>
                  <td>{ex.status}</td>
                  <td>
                    {role === 'staff' && ex.canManage ? (
                      <>
                        {ex.status === 'draft' ? (
                          <button
                            type="button"
                            className="ms-led-secondary"
                            disabled={busy}
                            onClick={() => void setStatus(ex.id, 'publish')}
                          >
                            Publish
                          </button>
                        ) : null}
                        {ex.status === 'published' ? (
                          <button
                            type="button"
                            className="ms-led-secondary"
                            disabled={busy}
                            onClick={() => void setStatus(ex.id, 'close')}
                          >
                            Close
                          </button>
                        ) : null}{' '}
                        <button
                          type="button"
                          className="ms-led-secondary"
                          disabled={busy}
                          onClick={() => void viewAttempts(ex.id)}
                        >
                          Attempts
                        </button>
                      </>
                    ) : null}
                    {role === 'student' && ex.status === 'published' ? (
                      <button
                        type="button"
                        className="ms-led-primary"
                        disabled={busy}
                        onClick={() => void startExam(ex.id)}
                      >
                        Start or resume
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {attempts.length > 0 ? (
        <div className="ms-plat-table-wrap">
          <table className="ms-plat-table">
            <thead>
              <tr>
                <th scope="col">Student</th>
                <th scope="col">Status</th>
                <th scope="col">Score</th>
              </tr>
            </thead>
            <tbody>
              {attempts.map((a) => (
                <tr key={a.id}>
                  <td>{a.studentName}</td>
                  <td>{a.status}</td>
                  <td>
                    {a.score == null ? '—' : `${a.score} / ${a.maxScore}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </DashBoard>
  );
}
