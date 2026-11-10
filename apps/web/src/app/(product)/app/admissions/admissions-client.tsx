'use client';

import { FormEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Year = { id: string; name: string };

type Guardian = {
  id?: string;
  givenName: string;
  familyName: string;
  email: string | null;
  phone: string | null;
  verificationState?: string;
};

export type Application = {
  id: string;
  applicationNumber: string;
  academicYearId: string;
  intendedGradeLevelId: string | null;
  givenName: string;
  familyName: string;
  preferredName: string | null;
  dateOfBirth: string;
  status: string;
  decisionReason: string | null;
  studentId: string | null;
  guardian: Guardian | null;
  guardianRelationship: string | null;
};

type AdmissionStatus =
  | 'received'
  | 'under_review'
  | 'waitlisted'
  | 'offered'
  | 'accepted'
  | 'enrolled'
  | 'rejected'
  | 'withdrawn';

export type PipelineSummary = {
  total: number;
  byStatus: Record<AdmissionStatus, number>;
  inPipeline: number;
  awaitingAcceptance: number;
  readyToEnrol: number;
};

const STATUS_META: Array<{
  key: AdmissionStatus;
  label: string;
  tone: 'idle' | 'active' | 'offer' | 'success' | 'danger' | 'muted';
}> = [
  { key: 'received', label: 'New', tone: 'idle' },
  { key: 'under_review', label: 'Under review', tone: 'active' },
  { key: 'waitlisted', label: 'Waitlist', tone: 'idle' },
  { key: 'offered', label: 'Offered', tone: 'offer' },
  { key: 'accepted', label: 'Offer accepted', tone: 'success' },
  { key: 'enrolled', label: 'Admitted', tone: 'success' },
  { key: 'rejected', label: 'Not successful', tone: 'danger' },
  { key: 'withdrawn', label: 'Withdrawn', tone: 'muted' },
];

const CSV_HEADERS = [
  'academicYearName',
  'givenName',
  'familyName',
  'dateOfBirth',
  'guardianGivenName',
  'guardianFamilyName',
  'guardianRelationship',
  'guardianEmail',
] as const;

function statusLabel(status: string): string {
  return STATUS_META.find((s) => s.key === status)?.label ?? status.replace(/_/g, ' ');
}

function yearName(years: Year[], id: string): string {
  return years.find((y) => y.id === id)?.name ?? '—';
}

function csvEscape(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

function downloadText(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i]!;
    const next = src[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === ',') {
      row.push(cell.trim());
      cell = '';
      continue;
    }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && next === '\n') i += 1;
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
      continue;
    }
    cell += ch;
  }
  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

export function AdmissionsClient({
  canEdit,
  years,
  initial,
  initialPipeline,
}: {
  canEdit: boolean;
  years: Year[];
  initial: { applications: Application[]; total: number };
  initialPipeline: PipelineSummary;
}) {
  const router = useRouter();
  const uid = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const detailCloseRef = useRef<HTMLButtonElement>(null);
  const importCloseRef = useRef<HTMLButtonElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const printRef = useRef<HTMLDivElement>(null);

  const [items, setItems] = useState(initial.applications);
  const [listTotal, setListTotal] = useState(initial.total);
  const [pipeline, setPipeline] = useState(initialPipeline);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<AdmissionStatus | ''>('');
  const [yearFilter, setYearFilter] = useState('');
  const [colApplicant, setColApplicant] = useState('');
  const [colGuardian, setColGuardian] = useState('');
  const [colStatus, setColStatus] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importPreview, setImportPreview] = useState<string[][]>([]);
  const [importErrors, setImportErrors] = useState<string[]>([]);

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detail, setDetail] = useState<Application | null>(null);
  const [printStamp, setPrintStamp] = useState('');

  const [yearId, setYearId] = useState(years[0]?.id ?? '');
  const [givenName, setGivenName] = useState('');
  const [familyName, setFamilyName] = useState('');
  const [dob, setDob] = useState('');
  const [gGiven, setGGiven] = useState('');
  const [gFamily, setGFamily] = useState('');
  const [gEmail, setGEmail] = useState('');
  const [gRel, setGRel] = useState('father');

  const filteredItems = useMemo(() => {
    const applicantQ = colApplicant.trim().toLowerCase();
    const guardianQ = colGuardian.trim().toLowerCase();
    return items.filter((a) => {
      if (colStatus && a.status !== colStatus) return false;
      if (yearFilter && a.academicYearId !== yearFilter) return false;
      if (applicantQ) {
        const name = `${a.givenName} ${a.familyName} ${a.preferredName ?? ''} ${a.applicationNumber}`.toLowerCase();
        if (!name.includes(applicantQ)) return false;
      }
      if (guardianQ) {
        const g = a.guardian
          ? `${a.guardian.givenName} ${a.guardian.familyName} ${a.guardian.email ?? ''}`
          : '';
        if (!g.toLowerCase().includes(guardianQ)) return false;
      }
      return true;
    });
  }, [items, colApplicant, colGuardian, colStatus, yearFilter]);

  useEffect(() => {
    const open = createOpen || detailOpen || importOpen;
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (createOpen) closeRef.current?.focus();
    else if (detailOpen) detailCloseRef.current?.focus();
    else if (importOpen) importCloseRef.current?.focus();
    function onKey(ev: KeyboardEvent) {
      if (ev.key !== 'Escape') return;
      if (createOpen) setCreateOpen(false);
      else if (importOpen) setImportOpen(false);
      else if (detailOpen) {
        setDetailOpen(false);
        setDetail(null);
      }
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [createOpen, detailOpen, importOpen]);

  async function refreshPipeline() {
    const res = await browserApi('/admissions/pipeline', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as { pipeline: PipelineSummary };
    setPipeline(data.pipeline);
  }

  async function loadList(
    nextStatus: AdmissionStatus | '' = status,
    nextQ = q,
    nextYear = yearFilter,
  ) {
    const params = new URLSearchParams();
    if (nextQ.trim()) params.set('q', nextQ.trim());
    if (nextStatus) params.set('status', nextStatus);
    if (nextYear) params.set('academicYearId', nextYear);
    params.set('limit', '100');
    const res = await browserApi(`/admissions/applications?${params}`, {
      method: 'GET',
      csrf: false,
    });
    if (!res.ok) {
      setError('Unable to load applications.');
      return;
    }
    const data = (await res.json()) as { applications: Application[]; total: number };
    setItems(data.applications);
    setListTotal(data.total);
  }

  async function selectStatus(next: AdmissionStatus | '') {
    setStatus(next);
    setError(null);
    await loadList(next, q, yearFilter);
  }

  async function search(e: FormEvent) {
    e.preventDefault();
    setError(null);
    await loadList(status, q, yearFilter);
  }

  function resetCreateForm() {
    setGivenName('');
    setFamilyName('');
    setDob('');
    setGGiven('');
    setGFamily('');
    setGEmail('');
    setGRel('father');
    setYearId(years[0]?.id ?? '');
  }

  async function openDetail(id: string) {
    setDetailOpen(true);
    setDetail(null);
    setDetailLoading(true);
    setError(null);
    try {
      const res = await browserApi(`/admissions/applications/${id}`, {
        method: 'GET',
        csrf: false,
      });
      if (!res.ok) {
        setError('Unable to load application details.');
        setDetailOpen(false);
        return;
      }
      const data = (await res.json()) as { application: Application };
      setDetail(data.application);
    } catch {
      setError('Unable to load application details.');
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  }

  function exportCsv() {
    const header = [
      'applicationNumber',
      'status',
      'academicYear',
      'givenName',
      'familyName',
      'preferredName',
      'dateOfBirth',
      'guardianGivenName',
      'guardianFamilyName',
      'guardianRelationship',
      'guardianEmail',
      'guardianPhone',
      'decisionReason',
      'studentId',
    ];
    const lines = [header.join(',')];
    for (const a of filteredItems) {
      lines.push(
        [
          a.applicationNumber,
          a.status,
          yearName(years, a.academicYearId),
          a.givenName,
          a.familyName,
          a.preferredName ?? '',
          a.dateOfBirth,
          a.guardian?.givenName ?? '',
          a.guardian?.familyName ?? '',
          a.guardianRelationship ?? '',
          a.guardian?.email ?? '',
          a.guardian?.phone ?? '',
          a.decisionReason ?? '',
          a.studentId ?? '',
        ]
          .map((v) => csvEscape(String(v)))
          .join(','),
      );
    }
    const stamp = new Date().toISOString().slice(0, 10);
    downloadText(
      `myskolos-admissions-intake-${stamp}.csv`,
      `${lines.join('\n')}\n`,
      'text/csv;charset=utf-8',
    );
    setMessage(`Exported ${filteredItems.length} row(s) as CSV.`);
  }

  function downloadImportTemplate() {
    const sampleYear = years[0]?.name ?? '2026/2027';
    const lines = [
      CSV_HEADERS.join(','),
      [
        sampleYear,
        'Amara',
        'Okonkwo',
        '2015-04-12',
        'Chidi',
        'Okonkwo',
        'father',
        'chidi.okonkwo@example.test',
      ]
        .map((v) => csvEscape(v))
        .join(','),
    ];
    downloadText(
      'myskolos-admissions-import-template.csv',
      `${lines.join('\n')}\n`,
      'text/csv;charset=utf-8',
    );
  }

  function onImportFile(file: File | null) {
    if (!file) return;
    setImportErrors([]);
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? '');
      const rows = parseCsv(text);
      if (rows.length < 2) {
        setImportErrors(['CSV needs a header row and at least one data row.']);
        setImportPreview([]);
        return;
      }
      const header = rows[0]!.map((h) => h.trim());
      const missing = CSV_HEADERS.filter((h) => !header.includes(h));
      if (missing.length) {
        setImportErrors([`Missing columns: ${missing.join(', ')}`]);
        setImportPreview([]);
        return;
      }
      setImportPreview(rows.slice(0, 21));
    };
    reader.readAsText(file);
  }

  async function runImport() {
    if (!canEdit || importPreview.length < 2) return;
    const header = importPreview[0]!.map((h) => h.trim());
    const idx = (name: string) => header.indexOf(name);
    const dataRows = importPreview.slice(1);
    if (dataRows.length > 50) {
      setImportErrors(['Import is limited to 50 rows per file (excluding header).']);
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    let ok = 0;
    const failures: string[] = [];
    for (let i = 0; i < dataRows.length; i += 1) {
      const row = dataRows[i]!;
      const yearLabel = row[idx('academicYearName')] ?? '';
      const year = years.find(
        (y) => y.name.toLowerCase() === yearLabel.trim().toLowerCase(),
      );
      if (!year) {
        failures.push(`Row ${i + 2}: unknown academic year “${yearLabel}”.`);
        continue;
      }
      const body = {
        academicYearId: year.id,
        givenName: row[idx('givenName')] ?? '',
        familyName: row[idx('familyName')] ?? '',
        dateOfBirth: row[idx('dateOfBirth')] ?? '',
        guardian: {
          givenName: row[idx('guardianGivenName')] ?? '',
          familyName: row[idx('guardianFamilyName')] ?? '',
          relationship: (row[idx('guardianRelationship')] || 'guardian').toLowerCase(),
          ...(row[idx('guardianEmail')]
            ? { email: row[idx('guardianEmail')] }
            : {}),
        },
      };
      try {
        const res = await browserApi('/admissions/applications', {
          method: 'POST',
          csrf: true,
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          failures.push(`Row ${i + 2}: create failed (${res.status}).`);
          continue;
        }
        ok += 1;
      } catch {
        failures.push(`Row ${i + 2}: network error.`);
      }
    }
    setBusy(false);
    setImportErrors(failures);
    if (ok > 0) {
      setMessage(`Imported ${ok} application(s).`);
      await Promise.all([loadList('', '', ''), refreshPipeline()]);
      setStatus('');
      setQ('');
      setYearFilter('');
      router.refresh();
    }
    if (failures.length === 0) {
      setImportOpen(false);
      setImportPreview([]);
    }
  }

  function printTable() {
    setPrintStamp(new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC');
    // Defer print so the stamp commits before the print dialog.
    window.setTimeout(() => window.print(), 0);
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/admissions/applications', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          academicYearId: yearId,
          givenName,
          familyName,
          dateOfBirth: dob,
          guardian: {
            givenName: gGiven,
            familyName: gFamily,
            relationship: gRel,
            ...(gEmail.trim() ? { email: gEmail.trim() } : {}),
          },
        }),
      });
      if (!res.ok) {
        setError('Application was not created.');
        return;
      }
      setMessage('Application created.');
      setCreateOpen(false);
      resetCreateForm();
      await Promise.all([loadList(status, q, yearFilter), refreshPipeline()]);
      router.refresh();
    } catch {
      setError('Application was not created.');
    } finally {
      setBusy(false);
    }
  }

  const conversionRate =
    pipeline.total > 0
      ? Math.round((pipeline.byStatus.enrolled / pipeline.total) * 100)
      : 0;

  return (
    <div className="ms-adm">
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert role="status">{message}</Alert> : null}

      <section className="ms-adm-kpis" aria-label="Admissions snapshot">
        <article className="ms-adm-kpi">
          <span className="ms-adm-kpi-label">Total applications</span>
          <strong className="ms-adm-kpi-value">{pipeline.total}</strong>
          <span className="ms-adm-kpi-note">All statuses · live</span>
        </article>
        <article className="ms-adm-kpi">
          <span className="ms-adm-kpi-label">In pipeline</span>
          <strong className="ms-adm-kpi-value">{pipeline.inPipeline}</strong>
          <span className="ms-adm-kpi-note">New → offer accepted</span>
        </article>
        <article className="ms-adm-kpi">
          <span className="ms-adm-kpi-label">Awaiting acceptance</span>
          <strong className="ms-adm-kpi-value">{pipeline.awaitingAcceptance}</strong>
          <span className="ms-adm-kpi-note">Offers outstanding</span>
        </article>
        <article className="ms-adm-kpi">
          <span className="ms-adm-kpi-label">Ready to enrol</span>
          <strong className="ms-adm-kpi-value">{pipeline.readyToEnrol}</strong>
          <span className="ms-adm-kpi-note">Accepted, not yet admitted</span>
        </article>
        <article className="ms-adm-kpi ms-adm-kpi-accent">
          <span className="ms-adm-kpi-label">Admit rate</span>
          <strong className="ms-adm-kpi-value">{conversionRate}%</strong>
          <span className="ms-adm-kpi-note">
            {pipeline.byStatus.enrolled} admitted of {pipeline.total}
          </span>
        </article>
      </section>

      <section className="ms-adm-pipeline ms-adm-no-print" aria-labelledby={`${uid}-pipe`}>
        <div className="ms-adm-section-head">
          <div>
            <h2 id={`${uid}-pipe`}>Pipeline</h2>
            <p>Live counts by stage. Select a stage to filter the intake table.</p>
          </div>
          {canEdit ? (
            <button
              type="button"
              className="ms-adm-btn-primary"
              disabled={busy || years.length === 0}
              onClick={() => {
                resetCreateForm();
                setCreateOpen(true);
              }}
            >
              + New application
            </button>
          ) : null}
        </div>
        <div className="ms-adm-stage-grid" role="tablist" aria-label="Admission stages">
          <button
            type="button"
            role="tab"
            className={`ms-adm-stage${status === '' ? ' ms-adm-stage-on' : ''}`}
            aria-selected={status === ''}
            onClick={() => void selectStatus('')}
          >
            <span className="ms-adm-stage-label">All</span>
            <strong className="ms-adm-stage-count">{pipeline.total}</strong>
          </button>
          {STATUS_META.map((stage) => {
            const count = pipeline.byStatus[stage.key] ?? 0;
            const selected = status === stage.key;
            return (
              <button
                key={stage.key}
                type="button"
                role="tab"
                className={`ms-adm-stage ms-adm-stage-${stage.tone}${selected ? ' ms-adm-stage-on' : ''}`}
                aria-selected={selected}
                onClick={() => void selectStatus(stage.key)}
              >
                <span className="ms-adm-stage-label">{stage.label}</span>
                <strong className="ms-adm-stage-count">{count}</strong>
              </button>
            );
          })}
        </div>
      </section>

      <section className="ms-adm-list" aria-labelledby={`${uid}-list`} ref={printRef}>
        <div className="ms-adm-section-head">
          <div className="ms-adm-title-row">
            <h2 id={`${uid}-list`}>Admission intake</h2>
            <span className="ms-adm-count" aria-live="polite">
              {filteredItems.length}
              {listTotal !== items.length ? ` / ${listTotal}` : ''}
            </span>
            {status ? (
              <span className="ms-adm-stage-chip">{statusLabel(status)}</span>
            ) : null}
          </div>
          {canEdit ? (
            <button
              type="button"
              className="ms-adm-btn-primary ms-adm-no-print"
              disabled={busy || years.length === 0}
              onClick={() => {
                resetCreateForm();
                setCreateOpen(true);
              }}
            >
              + New
            </button>
          ) : null}
        </div>
        <p className="ms-adm-section-sub">
          Click a row for full details
          {listTotal !== items.length ? ` · loaded ${items.length} of ${listTotal}` : ''}.
        </p>

        <div className="ms-adm-command ms-adm-no-print">
          <form className="ms-adm-command-find" onSubmit={search}>
            <div className="ms-adm-find-field">
              <label className="ms-adm-sr" htmlFor={`${uid}-q`}>
                Search application number or name
              </label>
              <input
                id={`${uid}-q`}
                className="ms-input ms-adm-find-input"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search application # or name…"
                autoComplete="off"
              />
            </div>
            <div className="ms-adm-find-field ms-adm-find-year">
              <label className="ms-adm-sr" htmlFor={`${uid}-year-filter`}>
                Academic year
              </label>
              <select
                id={`${uid}-year-filter`}
                className="ms-input ms-adm-find-select"
                value={yearFilter}
                onChange={(e) => {
                  const next = e.target.value;
                  setYearFilter(next);
                  void loadList(status, q, next);
                }}
              >
                <option value="">Any year</option>
                {years.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="ms-adm-btn-apply" disabled={busy}>
              Apply
            </button>
          </form>
          <div className="ms-adm-toolstrip" role="group" aria-label="Intake tools">
            {canEdit ? (
              <button
                type="button"
                className="ms-adm-tool"
                disabled={busy || years.length === 0}
                onClick={() => {
                  setImportErrors([]);
                  setImportPreview([]);
                  setImportOpen(true);
                }}
              >
                Import
              </button>
            ) : null}
            <button type="button" className="ms-adm-tool" disabled={busy} onClick={exportCsv}>
              Export
            </button>
            <button type="button" className="ms-adm-tool" disabled={busy} onClick={printTable}>
              Print
            </button>
          </div>
        </div>

        <div className="ms-adm-table-wrap">
          <table className="ms-adm-table ms-adm-table-rich">
            <thead>
              <tr>
                <th scope="col">Application</th>
                <th scope="col">Applicant</th>
                <th scope="col">Date of birth</th>
                <th scope="col">Year</th>
                <th scope="col">Guardian</th>
                <th scope="col">Status</th>
              </tr>
              <tr className="ms-adm-filter-row ms-adm-no-print">
                <th>
                  <span className="ms-adm-sr">Filter application</span>
                </th>
                <th>
                  <input
                    className="ms-input ms-adm-col-filter"
                    value={colApplicant}
                    onChange={(e) => setColApplicant(e.target.value)}
                    placeholder="Filter applicant…"
                    aria-label="Filter by applicant"
                  />
                </th>
                <th />
                <th>
                  <select
                    className="ms-input ms-adm-col-filter"
                    value={yearFilter}
                    aria-label="Filter by academic year"
                    onChange={(e) => {
                      const next = e.target.value;
                      setYearFilter(next);
                      void loadList(status, q, next);
                    }}
                  >
                    <option value="">Any</option>
                    {years.map((y) => (
                      <option key={y.id} value={y.id}>
                        {y.name}
                      </option>
                    ))}
                  </select>
                </th>
                <th>
                  <input
                    className="ms-input ms-adm-col-filter"
                    value={colGuardian}
                    onChange={(e) => setColGuardian(e.target.value)}
                    placeholder="Filter guardian…"
                    aria-label="Filter by guardian"
                  />
                </th>
                <th>
                  <select
                    className="ms-input ms-adm-col-filter"
                    value={colStatus}
                    aria-label="Filter by status"
                    onChange={(e) => setColStatus(e.target.value)}
                  >
                    <option value="">Any</option>
                    {STATUS_META.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.length === 0 ? (
                <tr className="ms-adm-empty-row">
                  <td colSpan={6}>
                    <div className="ms-adm-empty-board">
                      <p className="ms-adm-empty-title">
                        {items.length === 0
                          ? 'No applications yet'
                          : 'No matching applications'}
                      </p>
                      <p className="ms-adm-empty-copy">
                        {items.length === 0
                          ? 'Import a CSV or create a new application. Filters and columns stay ready for intake.'
                          : 'Adjust filters or search, then Apply.'}
                      </p>
                      {items.length === 0 && canEdit ? (
                        <button
                          type="button"
                          className="ms-adm-btn-primary"
                          disabled={busy || years.length === 0}
                          onClick={() => {
                            resetCreateForm();
                            setCreateOpen(true);
                          }}
                        >
                          + New application
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ) : (
                filteredItems.map((a) => (
                  <tr
                    key={a.id}
                    className="ms-adm-row-click"
                    tabIndex={0}
                    onClick={() => void openDetail(a.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        void openDetail(a.id);
                      }
                    }}
                  >
                    <td>
                      <span className="ms-adm-app-link">{a.applicationNumber}</span>
                    </td>
                    <td>
                      <strong>
                        {a.givenName} {a.familyName}
                      </strong>
                      {a.preferredName ? (
                        <span className="ms-adm-sub"> ({a.preferredName})</span>
                      ) : null}
                    </td>
                    <td className="ms-adm-num">{a.dateOfBirth}</td>
                    <td>{yearName(years, a.academicYearId)}</td>
                    <td>
                      {a.guardian
                        ? `${a.guardian.givenName} ${a.guardian.familyName}`
                        : '—'}
                    </td>
                    <td>
                      <span className={`ms-adm-pill ms-adm-pill-${a.status}`}>
                        {statusLabel(a.status)}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <p className="ms-adm-print-only ms-adm-print-footer">
          MySkolOS admissions intake
          {printStamp ? ` · printed ${printStamp}` : ''} · school-local data
        </p>
      </section>

      {!canEdit ? (
        <div className="ms-adm-no-print">
          <Alert>Only school administrators can create applications.</Alert>
        </div>
      ) : null}

      {canEdit && createOpen ? (
        <div className="ms-adm-modal-root ms-adm-no-print" role="presentation">
          <button
            type="button"
            className="ms-adm-modal-backdrop"
            aria-label="Close new application"
            onClick={() => setCreateOpen(false)}
          />
          <div
            className="ms-adm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${uid}-create-title`}
          >
            <header className="ms-adm-modal-head">
              <div>
                <p className="ms-adm-modal-kicker">Admissions</p>
                <h2 id={`${uid}-create-title`}>New application</h2>
                <p className="ms-adm-modal-sub">
                  School-local record only. Enrolment is a separate step after offer acceptance.
                </p>
              </div>
              <button
                ref={closeRef}
                type="button"
                className="ms-adm-modal-close"
                onClick={() => setCreateOpen(false)}
                disabled={busy}
              >
                Close
              </button>
            </header>
            <form className="ms-adm-modal-body" onSubmit={create}>
              <label className="ms-label" htmlFor={`${uid}-year`}>
                Academic year
              </label>
              <select
                id={`${uid}-year`}
                className="ms-input"
                value={yearId}
                onChange={(e) => setYearId(e.target.value)}
                required
                disabled={busy || years.length === 0}
              >
                {years.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name}
                  </option>
                ))}
              </select>
              <div className="ms-adm-form-grid">
                <TextField
                  id={`${uid}-gn`}
                  label="Applicant given name"
                  value={givenName}
                  onChange={(e) => setGivenName(e.target.value)}
                  required
                  disabled={busy}
                  placeholder="Amara"
                  hint="1–80 characters."
                  maxLength={80}
                />
                <TextField
                  id={`${uid}-fn`}
                  label="Applicant family name"
                  value={familyName}
                  onChange={(e) => setFamilyName(e.target.value)}
                  required
                  disabled={busy}
                  placeholder="Okonkwo"
                  hint="1–80 characters."
                  maxLength={80}
                />
              </div>
              <TextField
                id={`${uid}-dob`}
                label="Date of birth"
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
                required
                disabled={busy}
                hint="YYYY-MM-DD."
              />
              <div className="ms-adm-form-grid">
                <TextField
                  id={`${uid}-ggn`}
                  label="Guardian given name"
                  value={gGiven}
                  onChange={(e) => setGGiven(e.target.value)}
                  required
                  disabled={busy}
                  placeholder="Chidi"
                  hint="Primary guardian given name."
                  maxLength={80}
                />
                <TextField
                  id={`${uid}-gfn`}
                  label="Guardian family name"
                  value={gFamily}
                  onChange={(e) => setGFamily(e.target.value)}
                  required
                  disabled={busy}
                  placeholder="Okonkwo"
                  hint="Primary guardian family name."
                  maxLength={80}
                />
              </div>
              <TextField
                id={`${uid}-gem`}
                label="Guardian email"
                type="email"
                value={gEmail}
                onChange={(e) => setGEmail(e.target.value)}
                disabled={busy}
                placeholder="guardian@example.ng"
                hint="Optional. Does not grant portal access."
                maxLength={120}
              />
              <label className="ms-label" htmlFor={`${uid}-grel`}>
                Relationship
              </label>
              <select
                id={`${uid}-grel`}
                className="ms-input"
                value={gRel}
                onChange={(e) => setGRel(e.target.value)}
                disabled={busy}
              >
                {['father', 'mother', 'parent', 'guardian', 'other'].map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <div className="ms-adm-modal-actions">
                <Button type="submit" disabled={busy || !yearId}>
                  Create application
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setCreateOpen(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {detailOpen ? (
        <div className="ms-adm-modal-root ms-adm-no-print" role="presentation">
          <button
            type="button"
            className="ms-adm-modal-backdrop"
            aria-label="Close application details"
            onClick={() => {
              setDetailOpen(false);
              setDetail(null);
            }}
          />
          <div
            className="ms-adm-modal ms-adm-modal-wide"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${uid}-detail-title`}
          >
            <header className="ms-adm-modal-head">
              <div>
                <p className="ms-adm-modal-kicker">Intake record</p>
                <h2 id={`${uid}-detail-title`}>
                  {detailLoading
                    ? 'Loading…'
                    : detail
                      ? detail.applicationNumber
                      : 'Application'}
                </h2>
                <p className="ms-adm-modal-sub">
                  Full school-local application details. Enrolment and decisions stay on the detail
                  page.
                </p>
              </div>
              <button
                ref={detailCloseRef}
                type="button"
                className="ms-adm-modal-close"
                onClick={() => {
                  setDetailOpen(false);
                  setDetail(null);
                }}
              >
                Close
              </button>
            </header>
            <div className="ms-adm-modal-body">
              {detailLoading || !detail ? (
                <p className="ms-adm-empty-inline">Loading application…</p>
              ) : (
                <>
                  <dl className="ms-adm-detail-grid">
                    <div>
                      <dt>Status</dt>
                      <dd>
                        <span className={`ms-adm-pill ms-adm-pill-${detail.status}`}>
                          {statusLabel(detail.status)}
                        </span>
                      </dd>
                    </div>
                    <div>
                      <dt>Academic year</dt>
                      <dd>{yearName(years, detail.academicYearId)}</dd>
                    </div>
                    <div>
                      <dt>Given name</dt>
                      <dd>{detail.givenName}</dd>
                    </div>
                    <div>
                      <dt>Family name</dt>
                      <dd>{detail.familyName}</dd>
                    </div>
                    <div>
                      <dt>Preferred name</dt>
                      <dd>{detail.preferredName || '—'}</dd>
                    </div>
                    <div>
                      <dt>Date of birth</dt>
                      <dd>{detail.dateOfBirth}</dd>
                    </div>
                    <div>
                      <dt>Guardian</dt>
                      <dd>
                        {detail.guardian
                          ? `${detail.guardian.givenName} ${detail.guardian.familyName}`
                          : '—'}
                      </dd>
                    </div>
                    <div>
                      <dt>Relationship</dt>
                      <dd>{detail.guardianRelationship || '—'}</dd>
                    </div>
                    <div>
                      <dt>Guardian email</dt>
                      <dd>{detail.guardian?.email || '—'}</dd>
                    </div>
                    <div>
                      <dt>Guardian phone</dt>
                      <dd>{detail.guardian?.phone || '—'}</dd>
                    </div>
                    <div>
                      <dt>Decision reason</dt>
                      <dd>{detail.decisionReason || '—'}</dd>
                    </div>
                    <div>
                      <dt>Linked student</dt>
                      <dd>{detail.studentId || 'Not enrolled yet'}</dd>
                    </div>
                  </dl>
                  <div className="ms-adm-modal-actions">
                    <a className="ms-adm-btn-primary" href={`/app/admissions/${detail.id}`}>
                      Open full page
                    </a>
                    <button
                      type="button"
                      className="ms-adm-btn-ghost"
                      onClick={() => {
                        setDetailOpen(false);
                        setDetail(null);
                      }}
                    >
                      Close
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {canEdit && importOpen ? (
        <div className="ms-adm-modal-root ms-adm-no-print" role="presentation">
          <button
            type="button"
            className="ms-adm-modal-backdrop"
            aria-label="Close import"
            onClick={() => setImportOpen(false)}
          />
          <div
            className="ms-adm-modal ms-adm-modal-wide"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${uid}-import-title`}
          >
            <header className="ms-adm-modal-head">
              <div>
                <p className="ms-adm-modal-kicker">Import</p>
                <h2 id={`${uid}-import-title`}>Import applications (CSV)</h2>
                <p className="ms-adm-modal-sub">
                  Creates applications via the live API (max 50 rows). Academic year must match an
                  existing school year name. Not a bulk migration tool.
                </p>
              </div>
              <button
                ref={importCloseRef}
                type="button"
                className="ms-adm-modal-close"
                onClick={() => setImportOpen(false)}
                disabled={busy}
              >
                Close
              </button>
            </header>
            <div className="ms-adm-modal-body">
              <div className="ms-adm-modal-actions">
                <button
                  type="button"
                  className="ms-adm-btn-ghost"
                  onClick={downloadImportTemplate}
                  disabled={busy}
                >
                  Download template
                </button>
                <button
                  type="button"
                  className="ms-adm-btn-ghost"
                  disabled={busy}
                  onClick={() => fileRef.current?.click()}
                >
                  Choose CSV…
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".csv,text/csv"
                  hidden
                  onChange={(e) => onImportFile(e.target.files?.[0] ?? null)}
                />
              </div>
              {importErrors.length > 0 ? (
                <Alert tone="error" role="alert">
                  {importErrors.slice(0, 8).join(' ')}
                  {importErrors.length > 8 ? ` (+${importErrors.length - 8} more)` : ''}
                </Alert>
              ) : null}
              {importPreview.length > 1 ? (
                <>
                  <p className="ms-adm-empty-inline">
                    Previewing {Math.min(importPreview.length - 1, 20)} of {importPreview.length - 1}{' '}
                    data row(s).
                  </p>
                  <div className="ms-adm-table-wrap">
                    <table className="ms-adm-table">
                      <thead>
                        <tr>
                          {importPreview[0]!.map((h) => (
                            <th key={h} scope="col">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {importPreview.slice(1, 21).map((row, i) => (
                          <tr key={`imp-${i}`}>
                            {row.map((cell, j) => (
                              <td key={`${i}-${j}`}>{cell || '—'}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="ms-adm-modal-actions">
                    <Button type="button" disabled={busy} onClick={() => void runImport()}>
                      {busy ? 'Importing…' : 'Import rows'}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => setImportOpen(false)}
                    >
                      Cancel
                    </Button>
                  </div>
                </>
              ) : (
                <p className="ms-adm-empty-inline">
                  Choose a CSV that uses the template headers, including academicYearName matching
                  this school.
                </p>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

