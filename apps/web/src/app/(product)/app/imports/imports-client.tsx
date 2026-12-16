'use client';

import { FormEvent, useState } from 'react';
import { Alert, Button, SelectMenu } from '@myskolos/ui';
import { browserApi, browserCsrfToken } from '@/lib/browser-api';
import { DashBoard } from '@/components/dash/DashLayout';

type Entity = 'students' | 'guardians' | 'teachers';

type Job = {
  id: string;
  importNumber: string;
  entityType?: Entity;
  status: string;
  originalFilename: string;
  rowCount: number;
  validCount: number;
  invalidCount: number;
  createdCount: number;
  skippedCount: number;
  canCommit: boolean;
  errorSummary: string | null;
  detectedHeaders?: string[];
  columnMapping?: Record<string, string> | null;
  mappableFields?: Array<{ key: string; required: boolean }>;
  needsMapping?: boolean;
};

type Row = {
  rowNumber: number;
  rowStatus: string;
  errorCode: string | null;
  errorMessage: string | null;
  previewGivenName: string | null;
  previewFamilyName: string | null;
  plannedAction: string | null;
};

const ENTITY_LABEL: Record<Entity, string> = {
  students: 'Students',
  guardians: 'Guardians',
  teachers: 'Teachers',
};

export function ImportsClient({ initialJobs }: { initialJobs: Job[] }) {
  const [jobs, setJobs] = useState(initialJobs);
  const [active, setActive] = useState<{ job: Job; rows: Row[] } | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [entityType, setEntityType] = useState<Entity>('students');
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function applyJob(job: Job, rows: Row[]) {
    setActive({ job, rows });
    const next: Record<string, string> = { ...(job.columnMapping ?? {}) };
    setMapping(next);
  }

  async function upload(e: FormEvent) {
    e.preventDefault();
    if (!file) {
      setError('Choose a CSV or XLSX file.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Import file must be 5MB or smaller.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const token = await browserCsrfToken();
      const body = new FormData();
      body.set('entityType', entityType);
      body.set('file', file);
      const res = await fetch('/api/v1/imports', {
        method: 'POST',
        credentials: 'include',
        headers: { 'x-csrf-token': token },
        body,
      });
      const data = (await res.json()) as {
        job?: Job;
        rows?: Row[];
        code?: string;
        message?: string;
      };
      if (!res.ok || !data.job) {
        setError(data.message ?? data.code ?? 'Import upload rejected');
        return;
      }
      setJobs((prev) => [data.job!, ...prev]);
      applyJob(data.job, data.rows ?? []);
      setMessage(
        data.job.needsMapping
          ? `${data.job.importNumber}: map your spreadsheet columns, then validate.`
          : `${data.job.importNumber}: ${data.job.validCount} valid, ${data.job.invalidCount} invalid. Review before commit.`,
      );
      setFile(null);
    } finally {
      setBusy(false);
    }
  }

  async function openJob(id: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi(`/imports/${id}`, { method: 'GET', csrf: false });
      if (!res.ok) {
        setError('Unable to load import job');
        return;
      }
      const data = (await res.json()) as { job: Job; rows: Row[] };
      applyJob(data.job, data.rows);
    } finally {
      setBusy(false);
    }
  }

  async function saveMapping() {
    if (!active) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/imports/${active.job.id}/mapping`, {
        method: 'POST',
        body: JSON.stringify({ mapping }),
      });
      const data = (await res.json()) as {
        job?: Job;
        rows?: Row[];
        code?: string;
        message?: string;
      };
      if (!res.ok || !data.job) {
        setError(data.message ?? data.code ?? 'Mapping was not saved');
        return;
      }
      setJobs((prev) => prev.map((j) => (j.id === data.job!.id ? data.job! : j)));
      applyJob(data.job, data.rows ?? []);
      setMessage(
        `${data.job.importNumber}: ${data.job.validCount} valid, ${data.job.invalidCount} invalid.`,
      );
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!active?.job.canCommit) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/imports/${active.job.id}/commit`, {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: `ui-${active.job.id}-${active.job.importNumber}`,
        }),
      });
      const data = (await res.json()) as { job?: Job; code?: string; message?: string };
      if (!res.ok || !data.job) {
        setError(data.message ?? data.code ?? 'Commit failed');
        return;
      }
      setMessage(
        `Committed ${data.job.importNumber}: created ${data.job.createdCount}, skipped ${data.job.skippedCount}.`,
      );
      setJobs((prev) => prev.map((j) => (j.id === data.job!.id ? data.job! : j)));
      await openJob(data.job.id);
    } finally {
      setBusy(false);
    }
  }

  async function reverseImport() {
    if (!active || active.job.entityType !== 'students' || active.job.status !== 'committed') return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/imports/${active.job.id}/reverse`, { method: 'POST' });
      const data = (await res.json()) as { job?: Job; code?: string; message?: string };
      if (!res.ok || !data.job) {
        setError(data.message ?? data.code ?? 'Reversal failed');
        return;
      }
      setMessage(
        `${data.job.importNumber} was reversed. The pupils remain on record and are marked withdrawn.`,
      );
      setJobs((prev) => prev.map((j) => (j.id === data.job!.id ? data.job! : j)));
      await openJob(data.job.id);
    } finally {
      setBusy(false);
    }
  }

  const templateHref =
    entityType === 'guardians'
      ? '/api/v1/imports/guardians-template.csv'
      : entityType === 'teachers'
        ? '/api/v1/imports/teachers-template.csv'
        : '/api/v1/imports/students-template.csv';

  return (
    <div className="ms-mod" data-hydrated="true">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="info">{message}</Alert> : null}

      <DashBoard
        title="Upload CSV or XLSX"
        subtitle="Map columns if needed. Validate first. Commit is a separate step. Imports do not create portal logins."
      >
        <form onSubmit={upload} className="ms-staff-form" aria-label="Upload CSV or XLSX">
          <label className="ms-label" htmlFor="import-entity">
            Record type
          </label>
          <SelectMenu id="import-entity" className="ms-input" value={entityType} onChange={(v) => setEntityType(v as Entity)} disabled={busy} options={[{ value: "students", label: "Students" }, { value: "guardians", label: "Guardians" }, { value: "teachers", label: "Teachers (staff directory, no login)" }]} />
          <label className="ms-mod-file" htmlFor="import-csv">
            Spreadsheet file
            <span className="ms-mod-drop">
              <input
                id="import-csv"
                type="file"
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              <span className="ms-mod-drop-name">
                {file ? file.name : 'No file selected — CSV or XLSX'}
              </span>
            </span>
          </label>
          <div className="ms-staff-callout">
            <p>
              Column names can differ from MySkolOS fields. After upload you map them. XLSX uses the
              first visible sheet. Formulas are not executed — only cached values. XLS, XLSM and ODS
              stay closed. No public self-registration.
            </p>
            <p>
              <a className="ms-cc-page-btn" href={templateHref}>
                Download {ENTITY_LABEL[entityType].toLowerCase()} sample
              </a>
            </p>
          </div>
          <div className="ms-staff-actions">
            <Button type="submit" disabled={busy}>
              {busy ? 'Uploading…' : 'Upload'}
            </Button>
          </div>
        </form>
      </DashBoard>

      <DashBoard title="Recent imports" subtitle="Upload, preview, map fields, then confirm. One import pipeline.">
        <p>
          Welcome SMS and parent notification stay <strong>Not configured</strong>. This import does
          not send them. A committed student import can still be reversed by a school administrator
          when none of the pupils have attendance, an invoice, a payment, a mark, or a behaviour
          record.
        </p>
        <div className="ms-plat-table-wrap">
          <table className="ms-plat-table">
            <thead>
              <tr>
                <th scope="col">Job</th>
                <th scope="col">Type</th>
                <th scope="col">Status</th>
                <th scope="col">Valid</th>
                <th scope="col">File</th>
              </tr>
            </thead>
            <tbody>
              {jobs.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ color: 'var(--ms-muted)' }}>
                    No import jobs yet.
                  </td>
                </tr>
              ) : (
                jobs.map((j) => (
                  <tr key={j.id}>
                    <td>
                      <button
                        type="button"
                        className="ms-linkish"
                        onClick={() => openJob(j.id)}
                        disabled={busy}
                      >
                        {j.importNumber}
                      </button>
                    </td>
                    <td>{j.entityType ?? 'students'}</td>
                    <td>
                      <span className="ms-sg-status">{j.status}</span>
                    </td>
                    <td>
                      {j.validCount}/{j.rowCount}
                    </td>
                    <td>{j.originalFilename}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </DashBoard>

      {active ? (
        <DashBoard
          title={`Preview ${active.job.importNumber}`}
          subtitle={`Status ${active.job.status}. Valid ${active.job.validCount}, invalid ${active.job.invalidCount}${
            active.job.status === 'committed'
              ? `. Created ${active.job.createdCount}, skipped ${active.job.skippedCount}.`
              : '.'
          }`}
        >
          {(active.job.needsMapping || (active.job.mappableFields?.length ?? 0) > 0) &&
          active.job.status !== 'committed' ? (
            <div className="ms-staff-form" style={{ marginBottom: '1rem' }}>
              <p>
                <strong>Column map</strong> — each MySkolOS field to a spreadsheet column.
              </p>
              {(active.job.mappableFields ?? []).map((field) => (
                <label key={field.key} className="ms-label" htmlFor={`map-${field.key}`}>
                  {field.key}
                  {field.required ? ' *' : ''}
                  <SelectMenu id={`map-${field.key}`} className="ms-input" value={mapping[field.key] ?? ''} onChange={(v) => setMapping((prev) => ({ ...prev, [field.key]: v }))} disabled={busy} options={[{ value: "", label: field.required ? 'Select column' : '— skip —' }, ...(active.job.detectedHeaders ?? []).map((h) => ({ value: String(h), label: h }))]} />
                </label>
              ))}
              <Button type="button" disabled={busy} onClick={() => void saveMapping()}>
                Save mapping and validate
              </Button>
            </div>
          ) : null}
          <div className="ms-staff-actions">
            {active.job.canCommit ? (
              <Button type="button" disabled={busy} onClick={commit}>
                {busy ? 'Committing…' : 'Commit valid rows'}
              </Button>
            ) : null}
            {active.job.entityType === 'students' && active.job.status === 'committed' ? (
              <Button type="button" disabled={busy} onClick={() => void reverseImport()}>
                {busy ? 'Reversing…' : 'Reverse this import'}
              </Button>
            ) : null}
            <a className="ms-cc-page-btn" href={`/api/v1/imports/${active.job.id}/errors.csv`}>
              Download error report
            </a>
          </div>
          <div className="ms-plat-table-wrap" style={{ marginTop: '1rem' }}>
            <table className="ms-plat-table">
              <thead>
                <tr>
                  <th scope="col">Row</th>
                  <th scope="col">Status</th>
                  <th scope="col">Name</th>
                  <th scope="col">Detail</th>
                </tr>
              </thead>
              <tbody>
                {active.rows.length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ color: 'var(--ms-muted)' }}>
                      {active.job.needsMapping ? 'Map columns to preview rows.' : 'No rows.'}
                    </td>
                  </tr>
                ) : (
                  active.rows.map((r) => (
                    <tr key={r.rowNumber}>
                      <td>{r.rowNumber}</td>
                      <td>{r.rowStatus}</td>
                      <td>
                        {r.previewGivenName} {r.previewFamilyName}
                      </td>
                      <td>{r.errorMessage ?? r.plannedAction ?? '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </DashBoard>
      ) : null}
    </div>
  );
}
