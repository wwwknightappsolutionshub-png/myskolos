'use client';

import { useEffect, useMemo, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

function shiftDate(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const SLICE = ['#00203F', '#004E89', '#007EA7', '#4C6B8A', '#8AA4B8', '#C5D0D8'];

function donutBackground(rows: Array<{ count: number }>): string {
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  if (total <= 0) return '#e8eef3';
  let cursor = 0;
  const stops = rows.map((row, i) => {
    const start = cursor;
    cursor += (row.count / total) * 100;
    return `${SLICE[i % SLICE.length]} ${start}% ${cursor}%`;
  });
  return `conic-gradient(${stops.join(', ')})`;
}

const REASON_LABEL: Record<string, string> = {
  illness: 'Illness',
  medical_appointment: 'Medical appointment',
  family_matter: 'Family matter',
  transport: 'Transport',
  other: 'Other',
  unknown: 'Other coded',
};

/** School-wide admin-only absence-reason aggregates (EX-04). */
export function AbsenceReasonSchoolPanel({ anchorDate }: { anchorDate: string }) {
  const from = useMemo(() => shiftDate(anchorDate, -89), [anchorDate]);
  const to = anchorDate;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [byReason, setByReason] = useState<Array<{ reason: string; count: number }>>([]);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    void (async () => {
      const res = await browserApi(
        `/attendance/analytics/absence-reasons?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        { method: 'GET', csrf: false },
      );
      const body = (await res.json().catch(() => ({}))) as {
        report?: { byReason?: Array<{ reason: string; count: number }>; totalWithReason?: number };
        message?: string;
      };
      if (cancelled) return;
      setBusy(false);
      if (!res.ok) {
        setError(body.message ?? 'Absence-reason analytics require a school administrator.');
        setByReason([]);
        setTotal(0);
        return;
      }
      setError(null);
      setByReason(body.report?.byReason ?? []);
      setTotal(body.report?.totalWithReason ?? 0);
    })();
    return () => {
      cancelled = true;
    };
  }, [from, to]);

  const max = Math.max(1, ...byReason.map((row) => row.count));

  return (
    <div className="ms-att-analytics">
      <h2>Absence reasons (school)</h2>
      <p>
        Aggregates only. Reasons stay on the register and are not shown to parents or finance. Last 90
        days ending {to}.
      </p>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {busy ? <p>Loading…</p> : null}
      {!busy && total === 0 ? <p>No absence reasons were recorded in this range.</p> : null}
      {total > 0 ? (
        <div
          className="ms-att-reason-donut"
          role="img"
          aria-label="Absence reasons by count"
          style={{
            width: 120,
            height: 120,
            borderRadius: '50%',
            background: donutBackground(byReason),
          }}
        />
      ) : null}
      <p>
        <a href={`/api/v1/attendance/analytics/absence-reasons.csv?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`}>
          Download counts (CSV)
        </a>
      </p>
      <ul className="ms-att-reason-bars">
        {byReason.map((row) => (
          <li key={row.reason}>
            <span>{REASON_LABEL[row.reason] ?? row.reason}</span>
            <span className="ms-att-track" aria-hidden="true">
              <span style={{ width: `${(row.count / max) * 100}%` }} />
            </span>
            <strong>{row.count}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}