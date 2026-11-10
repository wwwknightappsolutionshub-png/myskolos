'use client';

import { useMemo, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { CtrlPage, patchControl } from '../ctrl-kit';
import type { ControlBundle } from '../control-data';

export function AdmissionNumbersClient({ data }: { data: ControlBundle }) {
  const [auto, setAuto] = useState(data.settings.admissionAuto);
  const [mode, setMode] = useState(data.settings.admissionMode);
  const [format, setFormat] = useState(data.settings.admissionFormat);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const sample = useMemo(() => {
    const year = String(new Date().getFullYear());
    return format
      .replaceAll('{YYYY}', year)
      .replaceAll('{YY}', year.slice(-2))
      .replaceAll('{CLASS}', 'JSS1')
      .replaceAll('{NNNN}', '0001')
      .replaceAll('{NNN}', '001')
      .replaceAll('{NN}', '01');
  }, [format]);

  async function save(nextAuto = auto) {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await patchControl({
        admissionAuto: nextAuto,
        admissionMode: mode,
        admissionFormat: format,
      });
      setAuto(nextAuto);
      setOk('Saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <CtrlPage
      title="Admission numbers"
      detail="Let MySkolOS give each new student the next number in your school’s format, or type them yourself."
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {ok ? <Alert tone="info">{ok}</Alert> : null}
      <div className="ms-ccpg-banner">
        {auto ? (
          <>
            <p>
              <strong>
                Now: automatic, {format.replace('{NNNN}', '####').replace('{NNN}', '###')}
              </strong>
            </p>
            <p>
              The next student will get <strong>{data.preview.nextSample}</strong>.
            </p>
            <p className="ms-ccpg-muted">
              A number typed when adding a student is always kept, so you can still number one by hand.
            </p>
            <button type="button" className="ms-led-secondary" disabled={busy} onClick={() => void save(false)}>
              Type numbers instead
            </button>
          </>
        ) : (
          <p>
            <strong>Now: typed by you.</strong> Each new student needs an admission number entered by
            hand, or MySkolOS will keep the previous default until you turn automatic numbers on.
          </p>
        )}
      </div>
      <p className="ms-ccpg-kicker">{auto ? 'Change the format' : 'Assign numbers automatically'}</p>
      <p className="ms-ccpg-muted">
        Students you already have keep their numbers. If your format matches numbers already on the
        register, MySkolOS carries on from the highest one.
      </p>
      <p className="ms-ccpg-label">How numbers are given</p>
      {(
        [
          ['school', 'In order, across the school', '0001, 0002, 0003… one count for everyone.'],
          ['class', 'In order, per class', 'Each class keeps its own count, with the class in the number.'],
          ['random', 'Random', 'Random digits that never repeat. Harder to guess.'],
        ] as const
      ).map(([value, title, detail]) => (
        <label key={value} className={`ms-ccpg-choice${mode === value ? ' is-on' : ''}`}>
          <input
            type="radio"
            name="adm-mode"
            checked={mode === value}
            onChange={() => setMode(value)}
          />
          <span>
            <strong>{title}</strong>
            <em>{detail}</em>
          </span>
        </label>
      ))}
      <label className="ms-ccpg-label">
        Your admission number format
        <input value={format} onChange={(e) => setFormat(e.target.value)} />
      </label>
      <p className="ms-ccpg-muted">
        Write your number once and leave blanks for MySkolOS to fill: {'{YYYY}'} the year of admission,{' '}
        {'{YY}'} the short year, {'{CLASS}'} the class (per class only), and {'{NNNN}'} the number, one N
        per digit. Anything else is kept as you write it.
      </p>
      <p className="ms-ccpg-muted">Students will get: {sample}, and then the next number.</p>
      <button type="button" className="ms-led-primary" disabled={busy} onClick={() => void save(true)}>
        {auto ? 'Save' : 'Turn on automatic numbers'}
      </button>
    </CtrlPage>
  );
}
