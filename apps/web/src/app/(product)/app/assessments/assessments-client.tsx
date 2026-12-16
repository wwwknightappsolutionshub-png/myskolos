'use client';

import { FormEvent, useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Alert, SelectMenu } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Offering = {
  id: string;
  className: string;
  subjectCode: string;
  subjectName: string;
  academicYearId: string;
  academicYearName: string;
};
type Assessment = {
  id: string;
  title: string;
  assessmentType: string;
  status: string;
  maxScore: number;
  weight?: number | null;
  dueOn?: string | null;
  className: string;
  subjectCode: string;
  academicTermId: string;
  academicTermName: string;
  classSubjectOfferingId: string;
};
type Term = {
  id: string;
  name: string;
  academicYearId: string;
  startsOn: string;
  endsOn: string;
};

function offeringLabel(o: Offering): string {
  return `${o.className} · ${o.subjectCode} — ${o.subjectName}`;
}

export function AssessmentsClient({
  offerings,
  assessments: initial,
  terms,
}: {
  offerings: Offering[];
  assessments: Assessment[];
  terms: Term[];
}) {
  const uid = useId();
  const [offeringId, setOfferingId] = useState(offerings[0]?.id ?? '');
  const matchingTerms = useMemo(() => {
    const yearId = offerings.find((o) => o.id === offeringId)?.academicYearId;
    return yearId ? terms.filter((t) => t.academicYearId === yearId) : [];
  }, [offerings, offeringId, terms]);
  const [termId, setTermId] = useState(matchingTerms[0]?.id ?? '');
  useEffect(() => {
    if (!matchingTerms.some((t) => t.id === termId)) {
      setTermId(matchingTerms[0]?.id ?? '');
    }
  }, [matchingTerms, termId]);

  const [assessments, setAssessments] = useState(() =>
    initial.filter(
      (a) =>
        (!offerings[0] || a.classSubjectOfferingId === offerings[0].id) &&
        (!matchingTerms[0] || a.academicTermId === matchingTerms[0].id),
    ),
  );
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [type, setType] = useState('test');
  const [maxScore, setMaxScore] = useState('40');
  const [weight, setWeight] = useState('40');
  const [dueOn, setDueOn] = useState('');
  const [find, setFind] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [openOnCreate, setOpenOnCreate] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const offering = offerings.find((o) => o.id === offeringId) ?? null;
  const term = matchingTerms.find((t) => t.id === termId) ?? null;

  const refresh = useCallback(async (nextOffering = offeringId, nextTerm = termId) => {
    if (!nextOffering || !nextTerm) {
      setAssessments([]);
      return;
    }
    setLoading(true);
    try {
      const params = new URLSearchParams({
        offeringId: nextOffering,
        academicTermId: nextTerm,
      });
      const res = await browserApi(`/assessments?${params}`, { method: 'GET', csrf: false });
      if (!res.ok) {
        setError('Could not load assessments for this class and term.');
        return;
      }
      const data = (await res.json()) as { assessments: Assessment[] };
      setAssessments(data.assessments);
    } finally {
      setLoading(false);
    }
  }, [offeringId, termId]);

  useEffect(() => {
    void refresh(offeringId, termId);
  }, [offeringId, termId, refresh]);

  const counts = useMemo(() => {
    const c = { open: 0, draft: 0, closed: 0 };
    for (const a of assessments) {
      if (a.status === 'open') c.open += 1;
      else if (a.status === 'draft') c.draft += 1;
      else if (a.status === 'closed') c.closed += 1;
    }
    return c;
  }, [assessments]);

  const visible = useMemo(() => {
    const needle = find.trim().toLowerCase();
    return assessments.filter((row) => {
      if (statusFilter && row.status !== statusFilter) return false;
      if (!needle) return true;
      return `${row.title} ${row.assessmentType} ${row.subjectCode}`.toLowerCase().includes(needle);
    });
  }, [assessments, find, statusFilter]);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!offeringId || !termId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/assessments', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          classSubjectOfferingId: offeringId,
          academicTermId: termId,
          title: title.trim() || `${type} assessment`,
          assessmentType: type,
          maxScore: Number(maxScore),
          weight: weight.trim() === '' ? null : Number(weight),
          ...(dueOn ? { dueOn } : {}),
          status: openOnCreate ? 'open' : 'draft',
        }),
      });
      if (!res.ok) {
        setError('Assessment was not created. Check the title and maximum score.');
        return;
      }
      const data = (await res.json()) as { assessment?: Assessment };
      setMessage('Assessment created. Open it to enter scores.');
      setTitle('');
      setAdding(false);
      await refresh();
      if (data.assessment?.id && (openOnCreate || data.assessment.status === 'open')) {
        // stay on list — teacher chooses Enter scores
      }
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

      <section className="ms-asm-context" aria-labelledby={`${uid}-ctx`}>
        <div className="ms-asm-context-copy">
          <p className="ms-asm-eyebrow">Working context</p>
          <h2 id={`${uid}-ctx`}>Which class and subject are you marking?</h2>
          <p className="ms-asm-hint">
            Assessments and score books are scoped to one class–subject offering and term. Pick that
            first, then create or open an assessment to enter marks.
          </p>
        </div>
        <div className="ms-asm-context-fields">
          <label className="ms-label" htmlFor={`${uid}-offering`}>
            Class / subject
            <SelectMenu id={`${uid}-offering`} className="ms-input" value={offeringId} onChange={(v) => {
                const next = v;
                setOfferingId(next);
                const yearId = offerings.find((o) => o.id === next)?.academicYearId;
                setTermId(terms.find((t) => t.academicYearId === yearId)?.id ?? '');
                setMessage(null);
              }}
              disabled={offerings.length === 0}
              options={[
                ...(offerings.length === 0
                  ? [{ value: '', label: 'No assigned offerings' }]
                  : offerings.map((o) => ({
                      value: String(o.id),
                      label: `${offeringLabel(o)} (${o.academicYearName})`,
                    }))),
              ]}
            />
          </label>
          <label className="ms-label" htmlFor={`${uid}-term`}>
            Term
            <SelectMenu id={`${uid}-term`} className="ms-input" value={termId} onChange={(v) => {
                setTermId(v);
                setMessage(null);
              }} disabled={matchingTerms.length === 0} options={[...matchingTerms.map((t) => ({ value: String(t.id), label: `${t.name} (${t.startsOn} – ${t.endsOn})` }))]} />
          </label>
        </div>
      </section>

      {offering && term ? (
        <>
          <div className="ms-asm-summary" aria-live="polite">
            <div className="ms-asm-summary-main">
              <p className="ms-asm-summary-kicker">{offering.academicYearName}</p>
              <h3>
                {offering.className}
                <span className="ms-asm-dot">·</span>
                {offering.subjectCode} {offering.subjectName}
              </h3>
              <p className="ms-asm-hint">
                {term.name}
                {loading ? ' · Loading…' : ` · ${assessments.length} assessment${assessments.length === 1 ? '' : 's'}`}
              </p>
            </div>
            <dl className="ms-asm-summary-stats">
              <div>
                <dt>Open for marks</dt>
                <dd>{counts.open}</dd>
              </div>
              <div>
                <dt>Draft</dt>
                <dd>{counts.draft}</dd>
              </div>
              <div>
                <dt>Closed</dt>
                <dd>{counts.closed}</dd>
              </div>
            </dl>
          </div>

          <section className="ms-asm-list" aria-labelledby={`${uid}-list`}>
            <header className="ms-asm-list-head">
              <div>
                <h2 id={`${uid}-list`}>Assessments this term</h2>
                <p className="ms-asm-hint">Open an assessment to enter scores for enrolled pupils.</p>
              </div>
              <input
                className="ms-input"
                value={find}
                onChange={(e) => setFind(e.target.value)}
                placeholder="Search title or type"
                aria-label="Search assessments"
              />
              <SelectMenu className="ms-input" value={statusFilter} aria-label="Assessment status" onChange={setStatusFilter} options={[{ value: "", label: "Any status" }, { value: "draft", label: "Draft" }, { value: "open", label: "Open" }, { value: "closed", label: "Closed" }]} />
              <button
                type="button"
                className="ms-asm-btn-primary"
                onClick={() => {
                  setAdding((v) => !v);
                  setError(null);
                }}
              >
                {adding ? 'Cancel' : 'Add assessment'}
              </button>
            </header>

            {adding ? (
              <form className="ms-asm-create" onSubmit={create}>
                <p className="ms-asm-create-scope">
                  Creating under <strong>{offering.className} / {offering.subjectCode}</strong> ·{' '}
                  <strong>{term.name}</strong>
                </p>
                <div className="ms-asm-create-grid">
                  <label className="ms-label" htmlFor={`${uid}-title`}>
                    Title
                    <input
                      id={`${uid}-title`}
                      className="ms-input"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g. First CA · Week 4"
                      required
                      disabled={busy}
                      autoFocus
                    />
                  </label>
                  <label className="ms-label" htmlFor={`${uid}-type`}>
                    Type
                    <SelectMenu id={`${uid}-type`} className="ms-input" value={type} onChange={setType} disabled={busy} options={[{ value: "classwork", label: "Classwork" }, { value: "test", label: "Test" }, { value: "exam", label: "Exam" }, { value: "other", label: "Other" }]} />
                  </label>
                  <label className="ms-label" htmlFor={`${uid}-max`}>
                    Maximum score
                    <input
                      id={`${uid}-max`}
                      className="ms-input"
                      type="number"
                      min={0.01}
                      step="0.01"
                      value={maxScore}
                      onChange={(e) => setMaxScore(e.target.value)}
                      required
                      disabled={busy}
                    />
                  </label>
                  <label className="ms-label" htmlFor={`${uid}-due`}>
                    Date
                    <input
                      id={`${uid}-due`}
                      className="ms-input"
                      type="date"
                      value={dueOn}
                      onChange={(e) => setDueOn(e.target.value)}
                      disabled={busy}
                    />
                  </label>
                  <label className="ms-label" htmlFor={`${uid}-weight`}>
                    Term weight
                    <input
                      id={`${uid}-weight`}
                      className="ms-input"
                      type="number"
                      min={0}
                      max={100}
                      step="1"
                      value={weight}
                      onChange={(e) => setWeight(e.target.value)}
                      disabled={busy}
                    />
                  </label>
                </div>
                <label className="ms-asm-check">
                  <input
                    type="checkbox"
                    checked={openOnCreate}
                    onChange={(e) => setOpenOnCreate(e.target.checked)}
                    disabled={busy}
                  />
                  Open for score entry immediately
                </label>
                <div className="ms-asm-create-actions">
                  <button type="submit" className="ms-asm-btn-primary" disabled={busy}>
                    {busy ? 'Saving…' : 'Save assessment'}
                  </button>
                  <p className="ms-asm-footnote">
                    Blank marks stay blank — they are never treated as zero.
                  </p>
                </div>
              </form>
            ) : null}

            {visible.length === 0 && !loading ? (
              <div className="ms-asm-empty">
                <p>No assessments for this class and term yet</p>
                <span>Add a test, classwork, or exam, then enter scores for each pupil.</span>
                {!adding ? (
                  <button type="button" className="ms-asm-btn-primary" onClick={() => setAdding(true)}>
                    Add the first assessment
                  </button>
                ) : null}
              </div>
            ) : (
              <ul className="ms-asm-cards">
                {visible.map((a) => {
                  const canScore = a.status === 'open';
                  return (
                    <li key={a.id} className="ms-asm-card">
                      <div className="ms-asm-card-main">
                        <div className="ms-asm-card-title-row">
                          <h3>{a.title}</h3>
                          <span className={`ms-asm-status ms-asm-status-${a.status}`}>{a.status}</span>
                        </div>
                        <p className="ms-asm-card-meta">
                          <span className="ms-asm-type">{a.assessmentType}</span>
                          <span className="ms-asm-dot">·</span>
                          Max {a.maxScore}
                          {a.dueOn ? (
                            <>
                              <span className="ms-asm-dot">·</span>
                              {a.dueOn}
                            </>
                          ) : null}
                          {a.weight != null ? (
                            <>
                              <span className="ms-asm-dot">·</span>
                              Weight {a.weight}
                            </>
                          ) : null}
                          <span className="ms-asm-dot">·</span>
                          {a.academicTermName}
                        </p>
                      </div>
                      <div className="ms-asm-card-actions">
                        {canScore ? (
                          <a className="ms-asm-btn-primary" href={`/app/assessments/${a.id}`}>
                            Enter scores
                          </a>
                        ) : (
                          <a className="ms-asm-btn-ghost" href={`/app/assessments/${a.id}`}>
                            {a.status === 'draft' ? 'Open score book' : 'View scores'}
                          </a>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <p className="ms-asm-footnote ms-asm-footnote-foot">
            Only staff with an active subject teaching assignment (or a school administrator) can
            manage these assessments. Form-teacher assignment alone is not enough.
          </p>
        </>
      ) : (
        <div className="ms-asm-empty">
          <p>No teaching offering available</p>
          <span>Ask an administrator to assign you to a class–subject offering first.</span>
        </div>
      )}
    </div>
  );
}
