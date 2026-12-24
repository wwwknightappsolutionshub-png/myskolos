'use client';

import { useEffect, useMemo, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Tab = 'summary' | 'trends' | 'notes';

type Summary = {
  registerDays: number;
  marked: number;
  present: number;
  late: number;
  absent: number;
  excused: number;
  attendedPercent: number | null;
  note?: string;
};

type TrendPoint = {
  period: string;
  marked: number;
  attendedPercent: number | null;
};

function shiftDate(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function AttendanceRegisterAnalytics({
  tab,
  classGroupId,
  anchorDate,
  teacherComment,
  onTeacherCommentChange,
  canEditNotes,
}: {
  tab: Tab;
  classGroupId: string;
  anchorDate: string;
  teacherComment: string;
  onTeacherCommentChange: (v: string) => void;
  canEditNotes: boolean;
}) {
  const from = useMemo(() => shiftDate(anchorDate, -27), [anchorDate]);
  const to = anchorDate;
  const [granularity, setGranularity] = useState<'day' | 'week' | 'month'>('week');
  const [summary, setSummary] = useState<Summary | null>(null);
  const [trends, setTrends] = useState<TrendPoint[]>([]);
  const [trendNote, setTrendNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!classGroupId || tab === 'notes') return;
    let cancelled = false;
    setBusy(true);
    setError(null);
    void (async () => {
      const path =
        tab === 'summary'
          ? `/attendance/analytics/summary?classGroupId=${encodeURIComponent(classGroupId)}&from=${from}&to=${to}`
          : `/attendance/analytics/trends?classGroupId=${encodeURIComponent(classGroupId)}&from=${from}&to=${to}&granularity=${granularity}`;
      const res = await browserApi(path, { method: 'GET', csrf: false });
      const body = (await res.json().catch(() => ({}))) as {
        summary?: Summary;
        trends?: { points: TrendPoint[]; note?: string | null };
        message?: string;
      };
      if (cancelled) return;
      setBusy(false);
      if (!res.ok) {
        setError(body.message ?? 'Could not load attendance analytics.');
        setSummary(null);
        setTrends([]);
        return;
      }
      if (tab === 'summary' && body.summary) setSummary(body.summary);
      if (tab === 'trends' && body.trends) {
        setTrends(body.trends.points ?? []);
        setTrendNote(body.trends.note ?? null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [classGroupId, from, to, tab, granularity]);

  if (!classGroupId) {
    return <p className="ms-att-section-sub">Choose a class to view analytics.</p>;
  }

  if (tab === 'notes') {
    return (
      <div className="ms-att-board">
        <h3 className="ms-att-section-sub" style={{ margin: 0, fontSize: '1rem', color: '#00203f' }}>
          Register notes
        </h3>
        <p className="ms-att-section-sub">
          Notes are saved with the daily register for this date. They do not replace attendance marks.
        </p>
        <div className="ms-att-note-box">
          <label htmlFor="att-register-notes">Comment for {anchorDate}</label>
          <textarea
            id="att-register-notes"
            className="ms-input"
            rows={5}
            maxLength={500}
            disabled={!canEditNotes}
            value={teacherComment}
            onChange={(e) => onTeacherCommentChange(e.target.value)}
            placeholder={canEditNotes ? 'Optional note for this register day…' : 'Notes are read-only for this date.'}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="ms-att-board">
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {busy ? <p>Loading…</p> : null}
      {tab === 'summary' && summary ? (
        <>
          <p className="ms-att-section-sub">
            {from} to {to}. {summary.note ?? ''}
          </p>
          <div className="ms-att-kpi-row">
            <div className="ms-att-kpi">
              <strong>{summary.attendedPercent == null ? '—' : `${summary.attendedPercent}%`}</strong>
              <span>Attending share (present, late, excused)</span>
            </div>
            <div className="ms-att-kpi">
              <strong>{summary.registerDays}</strong>
              <span>Days with a saved register</span>
            </div>
            <div className="ms-att-kpi">
              <strong>{summary.marked}</strong>
              <span>Marks recorded</span>
            </div>
          </div>
          <div className="ms-att-kpi-row">
            <div className="ms-att-kpi">
              <strong>{summary.present}</strong>
              <span>Present</span>
            </div>
            <div className="ms-att-kpi">
              <strong>{summary.late}</strong>
              <span>Late</span>
            </div>
            <div className="ms-att-kpi">
              <strong>{summary.absent}</strong>
              <span>Absent</span>
            </div>
            <div className="ms-att-kpi">
              <strong>{summary.excused}</strong>
              <span>Excused</span>
            </div>
          </div>
        </>
      ) : null}
      {tab === 'trends' ? (
        <div className="ms-att-granularity" role="group" aria-label="Trend granularity">
          {(['day', 'week', 'month'] as const).map((g) => (
            <button
              key={g}
              type="button"
              className={granularity === g ? 'is-active' : undefined}
              onClick={() => setGranularity(g)}
            >
              {g === 'day' ? 'Daily' : g === 'week' ? 'Weekly' : 'Monthly'}
            </button>
          ))}
        </div>
      ) : null}
      {tab === 'trends' && trendNote ? <p className="ms-att-section-sub">{trendNote}</p> : null}
      {tab === 'trends' && trends.length > 0 ? (
        <table className="ms-att-trend-table">
          <thead>
            <tr>
              <th>{granularity === 'day' ? 'Date' : granularity === 'week' ? 'Week starting' : 'Month'}</th>
              <th>Marks</th>
              <th>Attending %</th>
            </tr>
          </thead>
          <tbody>
            {trends.map((row) => (
              <tr key={row.period}>
                <td>{row.period}</td>
                <td>{row.marked}</td>
                <td>
                  {row.attendedPercent == null ? '—' : `${row.attendedPercent}%`}
                  {row.attendedPercent != null ? (
                    <div className="ms-att-trend-bar" aria-hidden>
                      <i style={{ width: `${Math.min(100, row.attendedPercent)}%` }} />
                    </div>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {tab === 'trends' && !busy && trends.length === 0 ? (
        <p>No weekly marks in this range yet.</p>
      ) : null}
    </div>
  );
}