'use client';

import { FormEvent, useId, useMemo, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi, browserCsrfToken } from '@/lib/browser-api';
import { LearningLibraryShell } from '@/components/dash/LearningLibraryShell';

type Scheme = {
  id: string;
  title: string;
  classGroupId: string;
  className: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  academicYearId: string | null;
  academicYearName: string | null;
  sourceKind: string;
  bodyText: string | null;
  originalFilename: string | null;
  detectedMime: string | null;
  byteSize: number | null;
  hasFile: boolean;
  downloadable: boolean;
  scanStatus: string | null;
  status: string;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
  mine: boolean;
};

type Mode = 'paste' | 'file';

const PLACEHOLDER_SCHEME = `FIRST TERM
WEEK 1
TOPIC: Introduction and safety
OBJECTIVES: …
RESOURCES: …

WEEK 2
TOPIC: …
`;

export function TeachingSchemeClient({
  isAdmin,
  schemes: initialSchemes,
  libraryUsed: initialUsed,
  libraryCap,
  classes,
  subjects,
  years,
}: {
  isAdmin: boolean;
  schemes: Scheme[];
  libraryUsed: number;
  libraryCap: number;
  classes: Array<{ id: string; name: string; academicYearId: string }>;
  subjects: Array<{ id: string; code: string; name: string }>;
  years: Array<{ id: string; name: string }>;
}) {
  const uid = useId();
  const [schemes, setSchemes] = useState(initialSchemes);
  const [libraryUsed, setLibraryUsed] = useState(initialUsed);
  const [mode, setMode] = useState<Mode>('paste');
  const [title, setTitle] = useState('');
  const [classGroupId, setClassGroupId] = useState(classes[0]?.id ?? '');
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? '');
  const [bodyText, setBodyText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [filter, setFilter] = useState('');

  const yearId = useMemo(() => {
    const cls = classes.find((c) => c.id === classGroupId);
    return cls?.academicYearId ?? years[0]?.id ?? '';
  }, [classGroupId, classes, years]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return schemes;
    return schemes.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.className.toLowerCase().includes(q) ||
        s.subjectName.toLowerCase().includes(q) ||
        s.subjectCode.toLowerCase().includes(q) ||
        s.createdByName.toLowerCase().includes(q),
    );
  }, [filter, schemes]);

  const openScheme = schemes.find((s) => s.id === openId) ?? null;

  async function refresh() {
    const res = await browserApi('/teaching-schemes', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as {
      schemes: Scheme[];
      libraryUsed: number;
    };
    setSchemes(data.schemes);
    setLibraryUsed(data.libraryUsed);
  }

  async function addToLibrary(submit: boolean) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      if (!classGroupId || !subjectId) {
        setError('Choose a class and subject.');
        return;
      }
      if (!title.trim()) {
        setError('Add a title for this scheme.');
        return;
      }

      if (mode === 'paste') {
        const res = await browserApi('/teaching-schemes/paste', {
          method: 'POST',
          csrf: true,
          body: JSON.stringify({
            title,
            classGroupId,
            subjectId,
            academicYearId: yearId || null,
            bodyText,
            submit,
          }),
        });
        const data = (await res.json()) as { scheme?: Scheme; message?: string; code?: string };
        if (!res.ok || !data.scheme) {
          setError(data.message ?? data.code ?? 'Scheme was not saved.');
          return;
        }
        setMessage(submit ? 'Scheme submitted for review.' : 'Draft saved to library.');
      } else {
        if (!file) {
          setError('Choose a PDF or plain text file.');
          return;
        }
        const token = await browserCsrfToken();
        const body = new FormData();
        body.set('title', title);
        body.set('classGroupId', classGroupId);
        body.set('subjectId', subjectId);
        if (yearId) body.set('academicYearId', yearId);
        body.set('submit', submit ? 'true' : 'false');
        body.set('file', file);
        const res = await fetch('/api/v1/teaching-schemes/file', {
          method: 'POST',
          credentials: 'include',
          headers: { 'x-csrf-token': token },
          body,
        });
        const data = (await res.json()) as { scheme?: Scheme; message?: string; code?: string };
        if (!res.ok || !data.scheme) {
          setError(data.message ?? data.code ?? 'Upload was not accepted.');
          return;
        }
        setMessage(submit ? 'Scheme submitted for review.' : 'File added to library.');
        setFile(null);
      }

      setTitle('');
      setBodyText('');
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function submitScheme(id: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/teaching-schemes/${id}/submit`, {
        method: 'POST',
        csrf: true,
      });
      if (!res.ok) {
        const data = (await res.json()) as { message?: string; code?: string };
        setError(data.message ?? data.code ?? 'Could not submit.');
        return;
      }
      setMessage('Submitted for supervisor review.');
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function review(id: string, decision: 'approved' | 'returned') {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/teaching-schemes/${id}/review`, {
        method: 'PATCH',
        csrf: true,
        body: JSON.stringify({ decision, reviewNote }),
      });
      if (!res.ok) {
        const data = (await res.json()) as { message?: string; code?: string };
        setError(data.message ?? data.code ?? 'Review failed.');
        return;
      }
      setMessage(decision === 'approved' ? 'Scheme approved.' : 'Scheme returned to author.');
      setReviewNote('');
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
      const res = await browserApi(`/teaching-schemes/${id}/archive`, {
        method: 'POST',
        csrf: true,
      });
      if (!res.ok) {
        const data = (await res.json()) as { message?: string; code?: string };
        setError(data.message ?? data.code ?? 'Could not archive.');
        return;
      }
      setMessage('Scheme archived.');
      if (openId === id) setOpenId(null);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <LearningLibraryShell
      title="Teaching Scheme"
      lede="Upload or paste schemes of work so lesson planning stays grounded in your school’s own outline. Supervisors can review submitted schemes here."
    >
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert role="status">{message}</Alert> : null}

      <section className="ms-tsch-composer" aria-labelledby={`${uid}-composer`}>
        <div className="ms-tsch-mode" role="tablist" aria-label="How to add a scheme">
          <button
            type="button"
            role="tab"
            className={`ms-tsch-mode-btn${mode === 'file' ? ' ms-tsch-mode-on' : ''}`}
            aria-selected={mode === 'file'}
            onClick={() => setMode('file')}
          >
            Upload a file
          </button>
          <button
            type="button"
            role="tab"
            className={`ms-tsch-mode-btn${mode === 'paste' ? ' ms-tsch-mode-on' : ''}`}
            aria-selected={mode === 'paste'}
            onClick={() => setMode('paste')}
          >
            Paste the text
          </button>
        </div>

        <form
          className="ms-tsch-form"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void addToLibrary(true);
          }}
        >
          <div className="ms-tsch-pair">
            <label className="ms-label" htmlFor={`${uid}-class`}>
              Class level
              <select
                id={`${uid}-class`}
                className="ms-input"
                value={classGroupId}
                onChange={(e) => setClassGroupId(e.target.value)}
                required
              >
                <option value="">Select a class level</option>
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
                <option value="">Select a subject</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="ms-label" htmlFor={`${uid}-title`}>
            Title
            <input
              id={`${uid}-title`}
              className="ms-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Basic Science JSS 2 — First Term"
              required
              maxLength={160}
            />
          </label>

          {mode === 'paste' ? (
            <>
              <label className="ms-label" htmlFor={`${uid}-body`}>
                Scheme of work
                <textarea
                  id={`${uid}-body`}
                  className="ms-input ms-tsch-textarea"
                  value={bodyText}
                  onChange={(e) => setBodyText(e.target.value)}
                  placeholder={PLACEHOLDER_SCHEME}
                  rows={12}
                  required
                />
              </label>
              <p className="ms-tsch-hint">
                Keep the week and topic headings — they are what let a lesson plan cite the right
                part of your scheme.
              </p>
            </>
          ) : (
            <>
              <label className="ms-label" htmlFor={`${uid}-file`}>
                Document
                <input
                  id={`${uid}-file`}
                  className="ms-input"
                  type="file"
                  accept=".pdf,.txt,application/pdf,text/plain"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
              </label>
              <p className="ms-tsch-hint">
                PDF with selectable text, or a plain text file. Up to 10 MB. Scanned or photographed
                pages are not supported yet — use “Paste the text” instead. PDF uploads need a live
                malware scanner (fail-closed if unavailable).
              </p>
            </>
          )}

          <div className="ms-tsch-actions">
            <button type="submit" className="ms-tsch-primary" disabled={busy}>
              Add to library
            </button>
            <button
              type="button"
              className="ms-tsch-ghost"
              disabled={busy}
              onClick={() => void addToLibrary(false)}
            >
              Save draft
            </button>
          </div>
        </form>
      </section>

      <section className="ms-tsch-library" aria-labelledby={`${uid}-docs`}>
        <div className="ms-tsch-library-head">
          <h2 id={`${uid}-docs`}>Documents</h2>
          <p className="ms-tsch-quota">
            {libraryUsed} of {libraryCap} used
          </p>
        </div>
        <div className="ms-tsch-library-find">
          <input
            className="ms-input"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Find by title, class, subject, or author"
            aria-label="Find schemes"
          />
        </div>

        {filtered.length === 0 ? (
          <div className="ms-tsch-empty">
            Nothing here yet. Add your first scheme of work above.
          </div>
        ) : (
          <ul className="ms-tsch-shelf">
            {filtered.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  className={`ms-tsch-card${openId === s.id ? ' ms-tsch-card-open' : ''}`}
                  onClick={() => setOpenId(openId === s.id ? null : s.id)}
                >
                  <span className="ms-tsch-card-title">{s.title}</span>
                  <span className="ms-tsch-card-meta">
                    {s.className} · {s.subjectCode} · {s.createdByName}
                  </span>
                  <span className={`ms-tsch-status ms-tsch-status-${s.status}`}>{s.status}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {openScheme ? (
        <section className="ms-tsch-reader" aria-label="Scheme detail">
          <div className="ms-tsch-reader-head">
            <div>
              <h3>{openScheme.title}</h3>
              <p className="ms-tsch-card-meta">
                {openScheme.className} · {openScheme.subjectName} · {openScheme.createdByName}
                {openScheme.academicYearName ? ` · ${openScheme.academicYearName}` : ''}
              </p>
            </div>
            <button type="button" className="ms-tsch-ghost" onClick={() => setOpenId(null)}>
              Close
            </button>
          </div>

          {openScheme.reviewNote ? (
            <Alert>
              Review note: {openScheme.reviewNote}
            </Alert>
          ) : null}

          {openScheme.bodyText ? (
            <pre className="ms-tsch-prose">{openScheme.bodyText}</pre>
          ) : openScheme.downloadable ? (
            <p className="ms-tsch-hint">
              PDF on file ({openScheme.originalFilename}).{' '}
              <a href={`/api/v1/teaching-schemes/${openScheme.id}/file`}>Download</a>
            </p>
          ) : (
            <p className="ms-tsch-hint">No inline text for this scheme.</p>
          )}

          <div className="ms-tsch-actions">
            {(openScheme.status === 'draft' || openScheme.status === 'returned') &&
            (openScheme.mine || isAdmin) ? (
              <button
                type="button"
                className="ms-tsch-primary"
                disabled={busy}
                onClick={() => void submitScheme(openScheme.id)}
              >
                Submit for review
              </button>
            ) : null}

            {isAdmin && openScheme.status === 'submitted' ? (
              <>
                <label className="ms-label ms-tsch-review-note" htmlFor={`${uid}-note`}>
                  Review note
                  <input
                    id={`${uid}-note`}
                    className="ms-input"
                    value={reviewNote}
                    onChange={(e) => setReviewNote(e.target.value)}
                    placeholder="Required when returning"
                  />
                </label>
                <button
                  type="button"
                  className="ms-tsch-primary"
                  disabled={busy}
                  onClick={() => void review(openScheme.id, 'approved')}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="ms-tsch-ghost"
                  disabled={busy}
                  onClick={() => void review(openScheme.id, 'returned')}
                >
                  Return
                </button>
              </>
            ) : null}

            {(openScheme.mine || isAdmin) && openScheme.status !== 'submitted' ? (
              <button
                type="button"
                className="ms-tsch-ghost"
                disabled={busy}
                onClick={() => void archive(openScheme.id)}
              >
                Archive
              </button>
            ) : null}
            {isAdmin && openScheme.status === 'submitted' ? (
              <button
                type="button"
                className="ms-tsch-ghost"
                disabled={busy}
                onClick={() => void archive(openScheme.id)}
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
