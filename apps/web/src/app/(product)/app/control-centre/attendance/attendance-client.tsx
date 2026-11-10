'use client';

import { FormEvent, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { CtrlCard, CtrlPage, CtrlToggle } from '../ctrl-kit';

export function AttendanceSettingsClient({
  initial,
}: {
  initial: { attendanceLinePercent: number; subjectPeriodAttendance: boolean };
}) {
  const [periodOn, setPeriodOn] = useState(initial.subjectPeriodAttendance);
  const [line, setLine] = useState(String(initial.attendanceLinePercent));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    const next = Number(line);
    if (!Number.isInteger(next) || next < 50 || next > 100) {
      setError('Often-absent line must be a whole number from 50 to 100.');
      return;
    }
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const res = await browserApi('/performance/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          subjectPeriodAttendance: periodOn,
          attendanceLinePercent: next,
        }),
      });
      const json = (await res.json()) as { message?: string };
      if (!res.ok) throw new Error(json.message ?? 'Could not save');
      setOk('Saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <CtrlPage
      title="Attendance"
      detail="Choose whether subject teachers mark each period, and the attendance percent below which a student is listed as often absent. Daily register still works either way."
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {ok ? <Alert tone="info">{ok}</Alert> : null}
      <form onSubmit={(e) => void save(e)}>
        <CtrlCard>
          <div className="ms-ccpg-row">
            <div>
              <strong>Subject-period attendance</strong>
              <p className="ms-ccpg-muted">
                When this is on, a subject teacher can mark their own periods. Marks already saved are kept if
                you turn it off.
              </p>
            </div>
            <CtrlToggle
              on={periodOn}
              onChange={setPeriodOn}
              label="Subject-period attendance"
            />
          </div>
        </CtrlCard>
        <CtrlCard>
          <label className="ms-label" htmlFor="att-line">
            List a student as often absent below this percent
            <input
              id="att-line"
              className="ms-input"
              type="number"
              min={50}
              max={100}
              step={1}
              value={line}
              onChange={(e) => setLine(e.target.value)}
              disabled={busy}
            />
          </label>
          <p className="ms-ccpg-muted">Used on attendance reports. Whole number from 50 to 100.</p>
        </CtrlCard>
        <button type="submit" className="ms-led-primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </form>
    </CtrlPage>
  );
}
