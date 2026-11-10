'use client';

import { FormEvent, useEffect, useId, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { LearningLibraryShell } from '@/components/dash/LearningLibraryShell';

type Question = {
  id: string;
  classGroupId: string;
  className: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  topic: string;
  stem: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: string;
  difficulty: string;
  status: string;
  createdByName: string;
  createdAt: string;
  mine: boolean;
};

type Tab = 'draft' | 'approved' | 'retired';

export function QuestionsArchiveClient({
  isAdmin,
  classes,
  subjects,
  initialClassId,
  initialSubjectId,
  initialQuestions,
  initialCounts,
}: {
  isAdmin: boolean;
  classes: Array<{ id: string; name: string; academicYearId: string }>;
  subjects: Array<{ id: string; code: string; name: string }>;
  initialClassId: string;
  initialSubjectId: string;
  initialQuestions: Question[];
  initialCounts: { draft: number; approved: number; retired: number };
}) {
  const uid = useId();
  const [classGroupId, setClassGroupId] = useState(initialClassId);
  const [subjectId, setSubjectId] = useState(initialSubjectId);
  const [tab, setTab] = useState<Tab>('draft');
  const [questions, setQuestions] = useState(initialQuestions);
  const [counts, setCounts] = useState(initialCounts);
  const [q, setQ] = useState('');
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [topic, setTopic] = useState('');
  const [stem, setStem] = useState('');
  const [optionA, setOptionA] = useState('');
  const [optionB, setOptionB] = useState('');
  const [optionC, setOptionC] = useState('');
  const [optionD, setOptionD] = useState('');
  const [correctOption, setCorrectOption] = useState('A');
  const [difficulty, setDifficulty] = useState('medium');

  const className = classes.find((c) => c.id === classGroupId)?.name ?? 'Class';
  const subjectName = subjects.find((s) => s.id === subjectId)?.name ?? 'Subject';

  useEffect(() => {
    void refresh('draft', initialClassId, initialSubjectId);
    // initial class/subject sync only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function refresh(nextTab = tab, nextClass = classGroupId, nextSubject = subjectId) {
    const params = new URLSearchParams();
    if (nextClass) params.set('classGroupId', nextClass);
    if (nextSubject) params.set('subjectId', nextSubject);
    params.set('status', nextTab);
    if (q.trim()) params.set('q', q.trim());
    const res = await browserApi(`/question-archive?${params}`, { method: 'GET', csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as {
      questions: Question[];
      counts: { draft: number; approved: number; retired: number };
    };
    setQuestions(data.questions);
    setCounts(data.counts);
  }

  async function onFilterChange(nextClass: string, nextSubject: string) {
    setClassGroupId(nextClass);
    setSubjectId(nextSubject);
    await refresh(tab, nextClass, nextSubject);
  }

  async function createQuestion(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/question-archive', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          classGroupId,
          subjectId,
          topic,
          stem,
          optionA,
          optionB,
          optionC,
          optionD,
          correctOption,
          difficulty,
        }),
      });
      const data = (await res.json()) as { question?: Question; message?: string; code?: string };
      if (!res.ok || !data.question) {
        setError(data.message ?? data.code ?? 'Question was not saved.');
        return;
      }
      setMessage('Draft question saved for review.');
      setTopic('');
      setStem('');
      setOptionA('');
      setOptionB('');
      setOptionC('');
      setOptionD('');
      setWriting(false);
      setTab('draft');
      await refresh('draft');
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(id: string, status: 'approved' | 'retired' | 'draft') {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/question-archive/${id}/status`, {
        method: 'PATCH',
        csrf: true,
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const data = (await res.json()) as { message?: string; code?: string };
        setError(data.message ?? data.code ?? 'Status update failed.');
        return;
      }
      setMessage(`Question marked ${status}.`);
      await refresh(tab);
    } finally {
      setBusy(false);
    }
  }

  return (
    <LearningLibraryShell
      title="Questions Archive"
      lede="Your school’s own exam questions. Write them yourself — each one is approved by an administrator before it can go in a paper."
    >
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert role="status">{message}</Alert> : null}

      <div className="ms-tsch-composer">
        <div className="ms-tsch-pair">
          <label className="ms-label" htmlFor={`${uid}-class`}>
            Class
            <select
              id={`${uid}-class`}
              className="ms-input"
              value={classGroupId}
              onChange={(e) => void onFilterChange(e.target.value, subjectId)}
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="ms-label" htmlFor={`${uid}-subject`}>
            Subject
            <select
              id={`${uid}-subject`}
              className="ms-input"
              value={subjectId}
              onChange={(e) => void onFilterChange(classGroupId, e.target.value)}
            >
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <section className="ms-tsch-composer" aria-label="AI drafting deferred">
        <h2 className="ms-tsch-section-title">Draft questions</h2>
        <p className="ms-tsch-hint">
          AI-assisted drafting is deferred (AI-02 / provider &amp; privacy gates). Use Write a
          question below for multiple-choice items.
        </p>
      </section>

      <section className="ms-tsch-library" aria-labelledby={`${uid}-bank`}>
        <div className="ms-tsch-library-head">
          <h2 id={`${uid}-bank`}>
            {className} {subjectName}
          </h2>
          <button
            type="button"
            className="ms-tsch-ghost"
            onClick={() => setWriting((v) => !v)}
          >
            {writing ? 'Close form' : 'Write a question'}
          </button>
        </div>

        {writing ? (
          <form className="ms-tsch-composer ms-tsch-form" onSubmit={createQuestion}>
            <label className="ms-label" htmlFor={`${uid}-topic`}>
              Topic
              <input
                id={`${uid}-topic`}
                className="ms-input"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. Equations of motion"
                required
              />
            </label>
            <label className="ms-label" htmlFor={`${uid}-stem`}>
              Question
              <textarea
                id={`${uid}-stem`}
                className="ms-input ms-tsch-textarea"
                rows={4}
                value={stem}
                onChange={(e) => setStem(e.target.value)}
                required
              />
            </label>
            <div className="ms-tsch-pair">
              <label className="ms-label">
                A
                <input className="ms-input" value={optionA} onChange={(e) => setOptionA(e.target.value)} required />
              </label>
              <label className="ms-label">
                B
                <input className="ms-input" value={optionB} onChange={(e) => setOptionB(e.target.value)} required />
              </label>
            </div>
            <div className="ms-tsch-pair">
              <label className="ms-label">
                C
                <input className="ms-input" value={optionC} onChange={(e) => setOptionC(e.target.value)} required />
              </label>
              <label className="ms-label">
                D
                <input className="ms-input" value={optionD} onChange={(e) => setOptionD(e.target.value)} required />
              </label>
            </div>
            <div className="ms-tsch-pair">
              <label className="ms-label" htmlFor={`${uid}-correct`}>
                Correct option
                <select
                  id={`${uid}-correct`}
                  className="ms-input"
                  value={correctOption}
                  onChange={(e) => setCorrectOption(e.target.value)}
                >
                  {['A', 'B', 'C', 'D'].map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ms-label" htmlFor={`${uid}-diff`}>
                Difficulty
                <select
                  id={`${uid}-diff`}
                  className="ms-input"
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value)}
                >
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
              </label>
            </div>
            <div className="ms-tsch-actions">
              <button type="submit" className="ms-tsch-primary" disabled={busy}>
                Save draft
              </button>
            </div>
          </form>
        ) : null}

        <div className="ms-tsch-mode" role="tablist" aria-label="Question status">
          {(
            [
              ['draft', `Drafts to review (${counts.draft})`],
              ['approved', `Approved (${counts.approved})`],
              ['retired', `Retired (${counts.retired})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              className={`ms-tsch-mode-btn${tab === key ? ' ms-tsch-mode-on' : ''}`}
              aria-selected={tab === key}
              onClick={() => {
                setTab(key);
                void refresh(key);
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="ms-tsch-library-find">
          <input
            className="ms-input"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void refresh();
            }}
            placeholder="Search topic or question"
            aria-label="Search questions"
          />
        </div>

        {questions.length === 0 ? (
          <div className="ms-tsch-empty">
            {tab === 'draft'
              ? 'No drafts waiting. Write a question to start the archive.'
              : tab === 'approved'
                ? 'No approved questions yet.'
                : 'No retired questions.'}
          </div>
        ) : (
          <ul className="ms-tsch-shelf">
            {questions.map((item) => (
              <li key={item.id} className="ms-tsch-reader">
                <div className="ms-tsch-reader-head">
                  <div>
                    <h3>{item.topic}</h3>
                    <p className="ms-tsch-card-meta">
                      {item.difficulty} · {item.createdByName}
                    </p>
                  </div>
                  <span className={`ms-tsch-status ms-tsch-status-${item.status}`}>{item.status}</span>
                </div>
                <p className="ms-tsch-stem">{item.stem}</p>
                <ol className="ms-tsch-options" type="A">
                  <li className={item.correctOption === 'A' ? 'ms-tsch-correct' : undefined}>
                    {item.optionA}
                  </li>
                  <li className={item.correctOption === 'B' ? 'ms-tsch-correct' : undefined}>
                    {item.optionB}
                  </li>
                  <li className={item.correctOption === 'C' ? 'ms-tsch-correct' : undefined}>
                    {item.optionC}
                  </li>
                  <li className={item.correctOption === 'D' ? 'ms-tsch-correct' : undefined}>
                    {item.optionD}
                  </li>
                </ol>
                <div className="ms-tsch-actions">
                  {isAdmin && item.status === 'draft' ? (
                    <button
                      type="button"
                      className="ms-tsch-primary"
                      disabled={busy}
                      onClick={() => void setStatus(item.id, 'approved')}
                    >
                      Approve
                    </button>
                  ) : null}
                  {(isAdmin || item.mine) && item.status !== 'retired' ? (
                    <button
                      type="button"
                      className="ms-tsch-ghost"
                      disabled={busy}
                      onClick={() => void setStatus(item.id, 'retired')}
                    >
                      Retire
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </LearningLibraryShell>
  );
}
