'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type ClassRow = {
  id: string;
  name: string;
  academicYearId: string;
  yearName: string;
  educationStage: string;
};
type YearRow = {
  id: string;
  name: string;
  isCurrent: boolean;
  status: string;
  classCount: number;
};
type TermRow = {
  id: string;
  name: string;
  academicYearId: string;
};

export function ReportCardsClient({
  initialYears,
  terms,
}: {
  isAdmin?: boolean;
  initialClasses: ClassRow[];
  initialYears: YearRow[];
  initialAcademicYearId: string;
  terms: TermRow[];
}) {
  const [years] = useState(initialYears);
  const [termId, setTermId] = useState('');
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selectedTerm = useMemo(() => terms.find((t) => t.id === termId) ?? null, [terms, termId]);

  async function onTermChange(next: string) {
    setTermId(next);
    setError(null);
    setClasses([]);
    if (!next) return;
    const term = terms.find((t) => t.id === next);
    if (!term) return;
    setBusy(true);
    try {
      const params = new URLSearchParams({ academicYearId: term.academicYearId });
      const res = await browserApi(`/grades-logbook/classes?${params}`, { method: 'GET', csrf: false });
      if (!res.ok) {
        setError('Could not load classes for this term.');
        return;
      }
      const data = (await res.json()) as { classes: ClassRow[] };
      setClasses(data.classes);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ms-rc">
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}

      <label className="ms-rc-term" htmlFor="rc-term">
        Term
        <select
          id="rc-term"
          className="ms-input"
          value={termId}
          onChange={(e) => void onTermChange(e.target.value)}
        >
          <option value="">Select one</option>
          {terms.map((t) => {
            const year = years.find((y) => y.id === t.academicYearId);
            const current = year?.isCurrent ? ' (current)' : '';
            return (
              <option key={t.id} value={t.id}>
                {t.name}
                {year ? ` · ${year.name}` : ''}
                {current}
              </option>
            );
          })}
        </select>
      </label>

      {!termId ? (
        <p className="ms-rc-empty">Choose a term to see class sheets.</p>
      ) : classes.length === 0 && !busy ? (
        <p className="ms-rc-empty">No classes in {selectedTerm?.name ?? 'this term'} yet.</p>
      ) : (
        <ul className="ms-rc-classes">
          {classes.map((c) => (
            <li key={c.id}>
              <span>
                {c.name}
                {c.educationStage ? ` (${c.educationStage})` : ''}
              </span>
              <Link href={`/app/report-cards/${c.id}?term=${encodeURIComponent(termId)}`}>
                Open Sheets →
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
