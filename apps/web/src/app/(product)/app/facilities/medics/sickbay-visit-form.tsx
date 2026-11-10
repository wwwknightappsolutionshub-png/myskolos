'use client';

import { FormEvent, useState } from 'react';
import { TimePickerField } from '../time-picker-field';

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function nowHm(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function SickbayVisitForm({
  studentName,
  studentId,
  defaultDay,
  showHeading = true,
  onCancel,
  onSubmit,
}: {
  studentName: string;
  studentId: string;
  defaultDay?: string;
  showHeading?: boolean;
  onCancel: () => void;
  onSubmit: (fd: FormData) => Promise<void>;
}) {
  const [day, setDay] = useState(defaultDay ?? todayIso());
  const [reason, setReason] = useState('');
  const [actionTaken, setActionTaken] = useState('');
  const [medicines, setMedicines] = useState<string[]>([]);
  const [medDraft, setMedDraft] = useState('');
  const [addingMed, setAddingMed] = useState(false);
  const [sentHome, setSentHome] = useState(false);
  const [share, setShare] = useState(false);
  const [busy, setBusy] = useState(false);

  function addMedicine() {
    const name = medDraft.trim();
    if (!name) {
      setAddingMed(true);
      return;
    }
    setMedicines((cur) => (cur.includes(name) ? cur : [...cur, name]));
    setMedDraft('');
    setAddingMed(false);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    fd.set('studentId', studentId);
    fd.set('visitedOn', day);
    fd.set('reason', reason);
    if (actionTaken.trim()) fd.set('actionTaken', actionTaken);
    fd.set('sentHome', sentHome ? 'true' : 'false');
    fd.set('shareWithParent', share ? 'true' : 'false');
    fd.set('medicines', JSON.stringify(medicines));
    setBusy(true);
    try {
      await onSubmit(fd);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="ms-hostel-stack" onSubmit={(e) => void submit(e)}>
      <input type="hidden" name="studentId" value={studentId} />
      {showHeading ? (
        <h3 className="ms-sdp-subhead" style={{ margin: 0 }}>
          Sickbay visit: {studentName}
        </h3>
      ) : null}
      <div className="ms-hostel-datetime">
        <label className="ms-field">
          <span className="ms-label">Day</span>
          <input className="ms-input" type="date" name="visitedOn" value={day} onChange={(e) => setDay(e.target.value)} required />
        </label>
        <TimePickerField id="sb-visit-time" name="visitedAt" label="Time" defaultValue={nowHm()} />
      </div>
      <label className="ms-field">
        <span className="ms-label">Complaint</span>
        <textarea className="ms-input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} required />
      </label>
      <label className="ms-field">
        <span className="ms-label">Action taken</span>
        <textarea className="ms-input" rows={3} value={actionTaken} onChange={(e) => setActionTaken(e.target.value)} />
      </label>
      <div>
        <span className="ms-label">Medicine given</span>
        {medicines.length === 0 && !addingMed ? <p className="ms-led-meta">None.</p> : null}
        {medicines.length > 0 ? (
          <ul>
            {medicines.map((m) => (
              <li key={m}>
                {m}{' '}
                <button type="button" className="ms-transport-link" onClick={() => setMedicines((cur) => cur.filter((x) => x !== m))}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {addingMed ? (
          <div className="ms-store-sizeadd">
            <input
              className="ms-input"
              value={medDraft}
              onChange={(e) => setMedDraft(e.target.value)}
              placeholder="Medicine name"
            />
            <button type="button" className="ms-led-secondary" onClick={addMedicine}>
              Add
            </button>
          </div>
        ) : (
          <button type="button" className="ms-led-secondary" onClick={() => setAddingMed(true)}>
            Add medicine
          </button>
        )}
      </div>
      <label className="ms-field ms-medics-check">
        <input type="checkbox" checked={sentHome} onChange={(e) => setSentHome(e.target.checked)} />
        <span>
          Sent home
          <small className="ms-led-meta">Parents without the app get an SMS saying so.</small>
        </span>
      </label>
      <label className="ms-field ms-medics-check">
        <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />
        <span>
          Share details with the parent
          <small className="ms-led-meta">
            Unticked, the parent sees only the time of the visit and whether the child was sent home.
          </small>
        </span>
      </label>
      <p className="ms-medics-note ms-medics-note--save">
        Saving tells the child’s parents in the app. An SMS goes only when the child is sent home, and it never names
        the complaint or the medicine.
      </p>
      <div className="ms-led-modal-actions">
        <button type="submit" className="ms-led-primary" disabled={busy}>
          Save visit
        </button>
        <button type="button" className="ms-led-secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  );
}
