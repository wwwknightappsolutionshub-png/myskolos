'use client';

import { FormEvent, useId, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { LearningLibraryShell } from '@/components/dash/LearningLibraryShell';

type Guide = {
  id: string;
  classGroupId: string;
  className: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  topic: string;
  objectives: string | null;
  durationMinutes: number;
  bodyText: string;
  status: string;
  createdByName: string;
  createdAt: string;
  mine: boolean;
};

const OUTLINE_PLACEHOLDER = `1. Starter (5 min)
2. Teach / explain
3. Guided practice
4. Independent task
5. Plenary / exit check
`;

export function TrainersGuideClient({
  isAdmin,
  classes,
  subjects,
  initialGuides,
}: {
  isAdmin: boolean;
  classes: Array<{ id: string; name: string; academicYearId: string }>;
  subjects: Array<{ id: string; code: string; name: string }>;
  initialGuides: Guide[];
}) {
  const uid = useId();
  const [guides, setGuides] = useState(initialGuides);
  const [classGroupId, setClassGroupId] = useState(classes[0]?.id ?? '');
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? '');
  const [topic, setTopic] = useState('');
  const [objectives, setObjectives] = useState('');
  const [minutes, setMinutes] = useState(40);
  const [bodyText, setBodyText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const open = guides.find((g) => g.id === openId) ?? null;

  async function refresh() {
    const res = await browserApi('/trainers-guides', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as { guides: Guide[] };
    setGuides(data.guides);
  }

  async function createGuide(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/trainers-guides', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          classGroupId,
          subjectId,
          topic,
          objectives: objectives || null,
          durationMinutes: minutes,
          bodyText,
        }),
      });
      const data = (await res.json()) as { guide?: Guide; message?: string; code?: string };
      if (!res.ok || !data.guide) {
        setError(data.message ?? data.code ?? 'Guide was not saved.');
        return;
      }
      setMessage('Teaching guide saved. You can edit the outline and mark it ready.');
      setTopic('');
      setObjectives('');
      setBodyText('');
      await refresh();
      setOpenId(data.guide.id);
    } finally {
      setBusy(false);
    }
  }

  async function markReady(id: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/trainers-guides/${id}/ready`, {
        method: 'POST',
        csrf: true,
      });
      if (!res.ok) {
        const data = (await res.json()) as { message?: string; code?: string };
        setError(data.message ?? data.code ?? 'Could not mark ready.');
        return;
      }
      setMessage('Guide marked ready for teaching.');
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function archive(id: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/trainers-guides/${id}/archive`, {
        method: 'POST',
        csrf: true,
      });
      if (!res.ok) {
        const data = (await res.json()) as { message?: string; code?: string };
        setError(data.message ?? data.code ?? 'Could not archive.');
        return;
      }
      setMessage('Guide archived.');
      if (openId === id) setOpenId(null);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <LearningLibraryShell
      title="Teaching Guide"
      lede="Give a topic and class, then write a full lesson outline you can edit and teach from. Guides stay with staff — nothing is shared with students or parents from this page."
    >
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert role="status">{message}</Alert> : null}

      <section className="ms-tsch-composer" aria-labelledby={`${uid}-create`}>
        <h2 id={`${uid}-create`} className="ms-tsch-section-title">
          Create a lesson outline
        </h2>
        <p className="ms-tsch-hint">
          AI lesson generation is deferred (AI-02). Write the outline yourself; keep week/topic
          language aligned with Teaching Scheme where useful.
        </p>
        <form className="ms-tsch-form" onSubmit={createGuide}>
          <div className="ms-tsch-pair">
            <label className="ms-label" htmlFor={`${uid}-class`}>
              Class
              <select
                id={`${uid}-class`}
                className="ms-input"
                value={classGroupId}
                onChange={(e) => setClassGroupId(e.target.value)}
                required
              >
                <option value="">Select a class...</option>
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
                onChange={(e) => setSubjectId(e.target.value)}
                required
              >
                <option value="">Select a subject...</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="ms-label" htmlFor={`${uid}-topic`}>
            Topic
            <input
              id={`${uid}-topic`}
              className="ms-input"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. Photosynthesis"
              required
            />
          </label>
          <div className="ms-tsch-objectives-row">
            <label className="ms-label" htmlFor={`${uid}-obj`}>
              Learning objectives (optional)
              <textarea
                id={`${uid}-obj`}
                className="ms-input ms-tsch-textarea"
                rows={4}
                value={objectives}
                onChange={(e) => setObjectives(e.target.value)}
                placeholder="Leave blank if you will fill objectives during teaching prep."
              />
            </label>
            <label className="ms-label" htmlFor={`${uid}-min`}>
              Minutes
              <input
                id={`${uid}-min`}
                className="ms-input"
                type="number"
                min={5}
                max={300}
                value={minutes}
                onChange={(e) => setMinutes(Number(e.target.value))}
              />
            </label>
          </div>
          <label className="ms-label" htmlFor={`${uid}-body`}>
            Lesson outline
            <textarea
              id={`${uid}-body`}
              className="ms-input ms-tsch-textarea"
              rows={10}
              value={bodyText}
              onChange={(e) => setBodyText(e.target.value)}
              placeholder={OUTLINE_PLACEHOLDER}
              required
            />
          </label>
          <div className="ms-tsch-actions">
            <button type="submit" className="ms-tsch-primary" disabled={busy}>
              Save teaching guide
            </button>
            <span className="ms-tsch-hint">You can edit everything afterwards.</span>
          </div>
        </form>
      </section>

      <section className="ms-tsch-library" aria-labelledby={`${uid}-yours`}>
        <div className="ms-tsch-library-head">
          <h2 id={`${uid}-yours`}>Your teaching guides</h2>
        </div>
        {guides.length === 0 ? (
          <div className="ms-tsch-empty">No guides yet. Create your first outline above.</div>
        ) : (
          <ul className="ms-tsch-shelf">
            {guides.map((g) => (
              <li key={g.id}>
                <button
                  type="button"
                  className={`ms-tsch-card${openId === g.id ? ' ms-tsch-card-open' : ''}`}
                  onClick={() => setOpenId(openId === g.id ? null : g.id)}
                >
                  <span className="ms-tsch-card-title">{g.topic}</span>
                  <span className="ms-tsch-card-meta">
                    {g.className} · {g.subjectCode} · {g.durationMinutes} min · {g.createdByName}
                  </span>
                  <span className={`ms-tsch-status ms-tsch-status-${g.status}`}>{g.status}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="ms-tsch-hint">
          + Teaching guides are yours to edit. Nothing is shared with students or parents from this
          page.
        </p>
      </section>

      {open ? (
        <section className="ms-tsch-reader" aria-label="Guide detail">
          <div className="ms-tsch-reader-head">
            <div>
              <h3>{open.topic}</h3>
              <p className="ms-tsch-card-meta">
                {open.className} · {open.subjectName} · {open.durationMinutes} minutes
              </p>
            </div>
            <button type="button" className="ms-tsch-ghost" onClick={() => setOpenId(null)}>
              Close
            </button>
          </div>
          {open.objectives ? (
            <div>
              <strong>Objectives</strong>
              <pre className="ms-tsch-prose">{open.objectives}</pre>
            </div>
          ) : null}
          <pre className="ms-tsch-prose">{open.bodyText}</pre>
          <div className="ms-tsch-actions">
            {(open.mine || isAdmin) && open.status === 'draft' ? (
              <button
                type="button"
                className="ms-tsch-primary"
                disabled={busy}
                onClick={() => void markReady(open.id)}
              >
                Mark ready
              </button>
            ) : null}
            {(open.mine || isAdmin) ? (
              <button
                type="button"
                className="ms-tsch-ghost"
                disabled={busy}
                onClick={() => void archive(open.id)}
              >
                Archive
              </button>
            ) : null}
          </div>
        </section>
      ) : null}
    </LearningLibraryShell>
  );
}
