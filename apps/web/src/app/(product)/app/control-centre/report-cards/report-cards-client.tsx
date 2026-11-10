'use client';

import { useState } from 'react';
import { Alert } from '@myskolos/ui';
import { CtrlCard, CtrlPage, CtrlToggle, patchControl } from '../ctrl-kit';
import type { ControlBundle } from '../control-data';

export function ReportCardSettingsClient({ data }: { data: ControlBundle }) {
  const [printOn, setPrintOn] = useState(data.settings.reportPositionPrint);
  const [familiesOn, setFamiliesOn] = useState(data.settings.reportPositionFamilies);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await patchControl({
        reportPositionPrint: printOn,
        reportPositionFamilies: familiesOn,
      });
      setOk('Saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <CtrlPage
      title="Report cards"
      detail="Choose where class position appears. Changes apply to report cards printed from now on and to what families see the next time they open their results; cards already printed are not changed."
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {ok ? <Alert tone="info">{ok}</Alert> : null}
      <CtrlCard>
        <div className="ms-ccpg-row">
          <div>
            <strong>Show class position on printed report cards</strong>
            <p className="ms-ccpg-muted">The PDF shows each student’s position in class and in each subject.</p>
          </div>
          <CtrlToggle on={printOn} onChange={setPrintOn} label="Show class position on printed report cards" />
        </div>
      </CtrlCard>
      <CtrlCard>
        <div className="ms-ccpg-row">
          <div>
            <strong>Show class position to parents and students</strong>
            <p className="ms-ccpg-muted">
              {familiesOn
                ? 'Families can see position on screen.'
                : 'Families do not see position on screen.'}
            </p>
          </div>
          <CtrlToggle
            on={familiesOn}
            onChange={setFamiliesOn}
            label="Show class position to parents and students"
          />
        </div>
      </CtrlCard>
      <button type="button" className="ms-led-primary" disabled={busy} onClick={() => void save()}>
        Save
      </button>
    </CtrlPage>
  );
}
