'use client';

import { FormEvent, useEffect, useId, useMemo, useState } from 'react';
import { Alert, SelectMenu } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { ReleasedPerformance, type ReleasedClass, type ReleasedSubject } from './released-performance';

type Offering = {
  id: string;
  className: string;
  subjectCode: string;
  subjectName: string;
  academicYearId: string;
  academicYearName: string;
};
type Term = {
  id: string;
  name: string;
  academicYearId: string;
  startsOn: string;
  endsOn: string;
};
type Snapshot = { id: string; status: string; versionNo: number };
type Pupil = {
  studentId: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  assessmentCount: number;
  enteredCount: number;
  missingCount: number;
  completeness: string;
  currentSnapshot: Snapshot | null;
};

function offeringLabel(o: Offering): string {
  return `${o.className} · ${o.subjectCode} ${o.subjectName}`;
}

export function ResultsClient({ offerings, terms }: { offerings: Offering[]; terms: Term[] }) {
  const uid = useId();
  const [offeringId, setOfferingId] = useState(offerings[0]?.id ?? '');
  const matchingTerms = useMemo(() => {
    const yearId = offerings.find((o) => o.id === offeringId)?.academicYearId;
    return yearId ? terms.filter((t) => t.academicYearId === yearId) : [];
  }, [offerings, offeringId, terms]);
  const [termId, setTermId] = useState(matchingTerms[0]?.id ?? '');
  const [pupils, setPupils] = useState<Pupil[]>([]);
  const [reviewed, setReviewed] = useState(false);
  const [policy, setPolicy] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [releasedClasses, setReleasedClasses] = useState<ReleasedClass[]>([]);
  const [releasedSubjects, setReleasedSubjects] = useState<ReleasedSubject[]>([]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return pupils;
    return pupils.filter(
      (p) =>
        p.givenName.toLowerCase().includes(needle) ||
        p.familyName.toLowerCase().includes(needle) ||
        p.admissionNumber.toLowerCase().includes(needle),
    );
  }, [pupils, q]);

  const summary = useMemo(() => {
    const complete = pupils.filter((p) => p.missingCount === 0 && p.assessmentCount > 0).length;
    const missing = pupils.filter((p) => p.missingCount > 0).length;
    const withSnap = pupils.filter((p) => p.currentSnapshot).length;
    return { complete, missing, withSnap, total: pupils.length };
  }, [pupils]);

  const step = reviewed ? 2 : 1;

  useEffect(() => {
    if (!termId) return;
    let cancelled = false;
    void browserApi(`/performance/academic?academicTermId=${encodeURIComponent(termId)}`, {
      method: 'GET',
      csrf: false,
    }).then(async (res) => {
      if (!res.ok || cancelled) return;
      const data = (await res.json()) as {
        snapshot?: { classes?: ReleasedClass[]; subjects?: ReleasedSubject[] };
      };
      if (cancelled) return;
      setReleasedClasses(data.snapshot?.classes ?? []);
      setReleasedSubjects(data.snapshot?.subjects ?? []);
    });
    return () => {
      cancelled = true;
    };
  }, [termId]);

  async function loadPreview() {
    if (!offeringId || !termId) return;
    const res = await browserApi(`/results?offeringId=${offeringId}&academicTermId=${termId}`, {
      method: 'GET',
      csrf: false,
    });
    if (!res.ok) {
      setError('Unable to load score completeness for this offering and term.');
      setPupils([]);
      setReviewed(true);
      return;
    }
    const data = (await res.json()) as {
      policyId: string;
      policyApproval: string;
      pupils: Pupil[];
    };
    setPolicy(`${data.policyId} (${data.policyApproval})`);
    setPupils(data.pupils);
    setReviewed(true);
  }

  async function review(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await loadPreview();
    } finally {
      setBusy(false);
    }
  }

  async function generate() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/results/drafts', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          classSubjectOfferingId: offeringId,
          academicTermId: termId,
        }),
      });
      if (!res.ok) {
        setError('Draft results were not generated. No partial update was applied.');
        return;
      }
      setMessage('Draft results generated.');
      await loadPreview();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ms-led">
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert role="status">{message}</Alert> : null}
      <ReleasedPerformance classes={releasedClasses} subjects={releasedSubjects} />

      <ol className="ms-led-steps" aria-label="Results workflow">
        <li className={`ms-led-step${step >= 1 ? ' ms-led-step-on' : ''}`}>
          <span className="ms-led-step-n">1</span>
          <span className="ms-led-step-label">Scope</span>
        </li>
        <li className={`ms-led-step${step >= 2 ? ' ms-led-step-on' : ''}`}>
          <span className="ms-led-step-n">2</span>
          <span className="ms-led-step-label">Completeness</span>
        </li>
        <li className={`ms-led-step${summary.withSnap > 0 ? ' ms-led-step-on' : ''}`}>
          <span className="ms-led-step-n">3</span>
          <span className="ms-led-step-label">Draft snapshots</span>
        </li>
      </ol>

      <section className="ms-led-board" aria-labelledby={`${uid}-scope`}>
        <header className="ms-led-board-head">
          <div>
            <h2 id={`${uid}-scope`}>Scope</h2>
            <p className="ms-led-meta">
              Offering and term for this freeze. Form-teacher assignment does not grant access.
            </p>
          </div>
        </header>
        <form className="ms-led-scope" onSubmit={review}>
          <label className="ms-label" htmlFor={`${uid}-offering`}>
            Offering
            <SelectMenu id={`${uid}-offering`} className="ms-input ms-led-input" value={offeringId} onChange={(v) => {
                const next = v;
                setOfferingId(next);
                const yearId = offerings.find((o) => o.id === next)?.academicYearId;
                setTermId(terms.find((t) => t.academicYearId === yearId)?.id ?? '');
                setPupils([]);
                setReviewed(false);
                setPolicy(null);
              }} required disabled={busy || offerings.length === 0} options={[...offerings.map((o) => ({ value: String(o.id), label: `${offeringLabel(o)} (${o.academicYearName})` }))]} />
          </label>
          <label className="ms-label" htmlFor={`${uid}-term`}>
            Term
            <SelectMenu id={`${uid}-term`} className="ms-input ms-led-input" value={termId} onChange={(v) => {
                setTermId(v);
                setPupils([]);
                setReviewed(false);
                setPolicy(null);
              }} required disabled={busy || matchingTerms.length === 0} options={[...matchingTerms.map((t) => ({ value: String(t.id), label: `${t.name} (${t.startsOn}–${t.endsOn})` }))]} />
          </label>
          <button
            type="submit"
            className="ms-led-primary"
            disabled={busy || !offeringId || !termId}
          >
            {busy ? 'Loading…' : 'Review completeness'}
          </button>
        </form>
      </section>

      {policy ? (
        <p className="ms-led-policy" role="note">
          Policy <code>{policy}</code> — weighted totals and official grade bands wait on an
          approved calculation policy.
        </p>
      ) : null}

      <section className="ms-led-board" aria-labelledby={`${uid}-complete`}>
        <header className="ms-led-board-head">
          <div>
            <h2 id={`${uid}-complete`}>Completeness ledger</h2>
            <p className="ms-led-meta">
              {reviewed
                ? `${summary.total} pupils · ${summary.complete} complete · ${summary.missing} with gaps · ${summary.withSnap} with snapshot`
                : 'Review scope to load the ledger'}
            </p>
          </div>
          {reviewed ? (
            <button
              type="button"
              className="ms-led-primary"
              onClick={() => void generate()}
              disabled={busy || pupils.length === 0}
            >
              {busy ? 'Saving…' : 'Generate draft results'}
            </button>
          ) : null}
        </header>

        {reviewed ? (
          <div className="ms-led-toolbar ms-led-toolbar-inboard">
            <input
              className="ms-input ms-led-input"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Find pupil or admission number"
              aria-label="Find pupils"
            />
          </div>
        ) : null}

        <div className="ms-led-table-wrap">
          <table className="ms-led-table">
            <thead>
              <tr>
                <th scope="col">Pupil</th>
                <th scope="col">Admission</th>
                <th scope="col">Entered</th>
                <th scope="col">Missing</th>
                <th scope="col">State</th>
                <th scope="col">Snapshot</th>
              </tr>
            </thead>
            <tbody>
              {!reviewed || filtered.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <div className="ms-led-empty">
                      <p>
                        {!reviewed
                          ? 'Ledger waiting on scope'
                          : pupils.length === 0
                            ? 'No pupils for this offering and term'
                            : 'No pupils match this search'}
                      </p>
                      <span>
                        {!reviewed
                          ? 'Choose offering and term, then review completeness.'
                          : 'Confirm enrolment and teaching assignment, then try again.'}
                      </span>
                    </div>
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr key={p.studentId}>
                    <td className="ms-led-strong">
                      {p.givenName} {p.familyName}
                    </td>
                    <td className="ms-led-num">{p.admissionNumber}</td>
                    <td className="ms-led-num">
                      {p.enteredCount}
                      <span className="ms-led-slash">/</span>
                      {p.assessmentCount}
                    </td>
                    <td className="ms-led-num">{p.missingCount}</td>
                    <td>
                      <span
                        className={`ms-led-tag ${
                          p.missingCount === 0 && p.assessmentCount > 0
                            ? 'ms-led-tag-open'
                            : 'ms-led-tag-draft'
                        }`}
                      >
                        {p.completeness}
                      </span>
                    </td>
                    <td>
                      {p.currentSnapshot ? (
                        <a className="ms-led-title-link" href={`/app/results/${p.currentSnapshot.id}`}>
                          {p.currentSnapshot.status} v{p.currentSnapshot.versionNo}
                        </a>
                      ) : (
                        <span className="ms-led-quiet">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
