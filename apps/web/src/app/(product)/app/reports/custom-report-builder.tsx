'use client';

import { useEffect, useState } from 'react';
import { Alert, Button } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { CollapsibleReportSection, PaginatedTable } from './reports-table-kit';

const FIELD_LABELS: Record<string, string> = {
  admissionNumber: 'Admission number',
  studentName: 'Student name',
  className: 'Class',
  levelName: 'Level (KG–SSS)',
  termAttendancePercent: 'Term attendance %',
  present: 'Present marks',
  late: 'Late marks',
  absent: 'Absent marks',
  excused: 'Excused marks',
  issuedAverage: 'Issued report average',
};

export function CustomReportBuilder({ academicYearId }: { academicYearId: string }) {
  const [allowed, setAllowed] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([
    'admissionNumber',
    'studentName',
    'className',
    'termAttendancePercent',
  ]);
  const [preview, setPreview] = useState<Record<string, string | number | null>[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void browserApi('/performance/custom/fields', { method: 'GET', csrf: false }).then(async (res) => {
      const body = (await res.json()) as { fields?: { attendance_enrolment?: string[] } };
      setAllowed(body.fields?.attendance_enrolment ?? []);
    });
  }, []);

  function toggle(field: string) {
    setPicked((prev) => (prev.includes(field) ? prev.filter((f) => f !== field) : [...prev, field]));
  }

  function selectAll() {
    setPicked([...allowed]);
  }

  function clearAll() {
    setPicked([]);
  }

  async function build() {
    setBusy(true);
    setError(null);
    const res = await browserApi('/performance/custom/build', {
      method: 'POST',
      csrf: true,
      body: JSON.stringify({
        template: 'attendance_enrolment',
        fields: picked,
        academicYearId,
      }),
    });
    const body = (await res.json()) as {
      report?: { rows?: Record<string, string | number | null>[]; rowCount?: number };
      message?: string;
    };
    setBusy(false);
    if (!res.ok) {
      setError(body.message ?? 'Could not build report.');
      setPreview([]);
      return;
    }
    setPreview(body.report?.rows ?? []);
  }

  return (
    <section className="ms-perf-custom-composer" aria-label="Custom report builder">
      <header className="ms-perf-custom-head">
        <div>
          <p className="ms-perf-custom-kicker">Column picker</p>
          <h2 className="ms-perf-custom-title">Custom report</h2>
          <p className="ms-perf-custom-lede">
            Choose allowlisted columns, then preview. Behaviour narrative and guardian contact stay out.
          </p>
        </div>
        <div className="ms-perf-custom-actions">
          <Button type="button" variant="secondary" disabled={allowed.length === 0} onClick={selectAll}>
            Select all
          </Button>
          <Button type="button" variant="secondary" disabled={picked.length === 0} onClick={clearAll}>
            Clear
          </Button>
          <button
            type="button"
            className="ms-led-primary ms-perf-custom-preview-btn"
            disabled={busy || picked.length === 0}
            onClick={() => void build()}
          >
            {busy ? 'Building…' : 'Preview report'}
          </button>
        </div>
      </header>

      {error ? <Alert tone="error">{error}</Alert> : null}

      <div className="ms-perf-custom-toolbar">
        <span className="ms-perf-custom-toolbar-label">Columns</span>
        <div className="ms-perf-custom-chips" role="group" aria-label="Report columns">
          {allowed.length === 0 ? (
            <p className="ms-led-meta">Loading available columns…</p>
          ) : (
            allowed.map((field) => {
              const on = picked.includes(field);
              return (
                <button
                  key={field}
                  type="button"
                  className={`ms-perf-custom-chip${on ? ' is-on' : ''}`}
                  aria-pressed={on}
                  onClick={() => toggle(field)}
                >
                  {FIELD_LABELS[field] ?? field}
                </button>
              );
            })
          )}
        </div>
        <p className="ms-perf-custom-count">
          {picked.length} of {allowed.length || '—'} selected
        </p>
      </div>

      {preview.length > 0 ? (
        <CollapsibleReportSection
          title="Preview results"
          defaultOpen
          count={preview.length}
          meta="Paginated sample from your school data for the selected year."
        >
          <PaginatedTable
            label="Custom report preview"
            items={preview}
            rowKey={(row) =>
              `${String(row.admissionNumber ?? '')}|${String(row.studentName ?? '')}|${String(row.className ?? '')}`
            }
            columns={
              <tr>
                {picked.map((f) => (
                  <th key={f}>{FIELD_LABELS[f] ?? f}</th>
                ))}
              </tr>
            }
            renderCells={(row) => (
              <>
                {picked.map((f) => (
                  <td key={f}>{row[f] == null ? '—' : String(row[f])}</td>
                ))}
              </>
            )}
          />
        </CollapsibleReportSection>
      ) : (
        <p className="ms-perf-custom-hint">Pick columns and use Preview report to see rows here — without scrolling past the main report.</p>
      )}
    </section>
  );
}