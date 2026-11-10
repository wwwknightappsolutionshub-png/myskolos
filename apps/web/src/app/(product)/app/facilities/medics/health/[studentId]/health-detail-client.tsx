'use client';

import { FormEvent, useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { SickbayVisitForm } from '../../sickbay-visit-form';

type Caps = {
  canWriteHealth?: boolean;
  canWriteSickbay?: boolean;
};

type Profile = {
  studentId: string;
  name: string;
  admissionNumber: string | null;
  className: string;
  limited?: boolean;
  bloodGroup: string;
  genotype: string;
  allergies: string;
  conditions: string;
  medications: string;
  doctorName: string;
  hospital: string;
  insurance: string;
  emergencyName: string;
  emergencyPhone: string;
  notesStaff: string;
  notesParent: string;
};

type Vaccine = { id: string; vaccineName: string; givenOn: string };
type Visit = {
  id: string;
  visitedOn: string;
  visitedAt: string | null;
  reason: string;
  actionTaken: string | null;
  outcome: string | null;
  sentHome: boolean;
};

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="ms-led-modal-root">
      <button type="button" className="ms-led-modal-backdrop" aria-label="Close" onClick={onClose} />
      <div className="ms-led-modal ms-transport-modal" role="dialog" aria-modal="true">
        <div className="ms-led-modal-head">
          <h2>{title}</h2>
          <button type="button" className="ms-led-modal-close" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="ms-led-modal-body">{children}</div>
      </div>
    </div>
  );
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function hasRecord(p: Profile): boolean {
  return Boolean(
    p.bloodGroup ||
      p.genotype ||
      p.allergies ||
      p.conditions ||
      p.medications ||
      p.doctorName ||
      p.hospital ||
      p.insurance ||
      p.emergencyName ||
      p.emergencyPhone ||
      p.notesParent,
  );
}

export function HealthDetailClient({ studentId }: { studentId: string }) {
  const [error, setError] = useState('');
  const [caps, setCaps] = useState<Caps | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [vaccines, setVaccines] = useState<Vaccine[]>([]);
  const [sickbay, setSickbay] = useState<Visit[]>([]);
  const [recordOpen, setRecordOpen] = useState(false);
  const [visitOpen, setVisitOpen] = useState(true);
  const [draft, setDraft] = useState<Profile | null>(null);
  const [vName, setVName] = useState('');
  const [vOn, setVOn] = useState(todayIso());
  const [visitFormKey, setVisitFormKey] = useState(0);

  const readErr = async (res: Response) => {
    const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
    return data.message ?? data.code ?? 'Request failed';
  };

  const load = useCallback(async () => {
    const [ctxRes, healthRes] = await Promise.all([
      browserApi('/medics/context', { csrf: false }),
      browserApi(`/medics/health/${studentId}`, { csrf: false }),
    ]);
    if (!ctxRes.ok) {
      setError(await readErr(ctxRes));
      return;
    }
    if (!healthRes.ok) {
      setError(await readErr(healthRes));
      return;
    }
    const ctx = (await ctxRes.json()) as { caps: Caps };
    const body = (await healthRes.json()) as { profile: Profile; vaccinations: Vaccine[]; sickbay?: Visit[] };
    setCaps(ctx.caps);
    setProfile(body.profile);
    setVaccines(body.vaccinations ?? []);
    setSickbay(body.sickbay ?? []);
  }, [studentId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveRecord(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const res = await browserApi(`/medics/health/${studentId}`, {
      method: 'POST',
      body: JSON.stringify({
        bloodGroup: draft.bloodGroup,
        genotype: draft.genotype,
        allergies: draft.allergies,
        conditions: draft.conditions,
        medications: draft.medications,
        doctorName: draft.doctorName,
        hospital: draft.hospital,
        insurance: draft.insurance,
        emergencyName: draft.emergencyName,
        emergencyPhone: draft.emergencyPhone,
        notesStaff: draft.notesStaff,
        notesParent: draft.notesParent,
      }),
    });
    if (!res.ok) {
      setError(await readErr(res));
      return;
    }
    const body = (await res.json()) as { profile: Profile; vaccinations: Vaccine[]; sickbay?: Visit[] };
    setProfile(body.profile);
    setVaccines(body.vaccinations ?? []);
    setSickbay(body.sickbay ?? []);
    setRecordOpen(false);
  }

  async function addVaccine(e: FormEvent) {
    e.preventDefault();
    const res = await browserApi(`/medics/health/${studentId}/vaccinations`, {
      method: 'POST',
      body: JSON.stringify({ vaccineName: vName, givenOn: vOn }),
    });
    if (!res.ok) {
      setError(await readErr(res));
      return;
    }
    const body = (await res.json()) as { vaccinations: Vaccine[] };
    setVaccines(body.vaccinations);
    setVName('');
  }

  async function addVisit(fd: FormData) {
    const res = await browserApi('/medics/sickbay', { method: 'POST', body: fd });
    if (!res.ok) {
      setError(await readErr(res));
      return;
    }
    setVisitFormKey((k) => k + 1);
    await load();
  }

  if (!profile) {
    return error ? <Alert tone="error">{error}</Alert> : <p className="ms-led-meta">Loading…</p>;
  }

  return (
    <div className="ms-desk ms-medics-desk">
      {error ? (
        <Alert tone="error">
          {error}{' '}
          <button type="button" className="ms-transport-link" onClick={() => setError('')}>
            Dismiss
          </button>
        </Alert>
      ) : null}
      <p>
        <Link className="ms-transport-link" href="/app/facilities/medics/health">
          ← Health list
        </Link>
      </p>
      <h2 style={{ margin: '0 0 0.25rem', color: 'var(--ms-navy)' }}>{profile.name}</h2>
      <p className="ms-led-meta" style={{ marginTop: 0 }}>
        {[profile.admissionNumber, profile.className].filter((v) => v && v !== '—').join(' · ') || '—'}
      </p>
      <section className="ms-desk-panel">
        <p className="ms-medics-note">
          <strong>Who sees this.</strong> The owner, admins, the health officer and the child’s parents see the whole
          record. Teachers see the emergency card (allergies, conditions, who to call) only.
        </p>
      </section>
      {profile.limited ? (
        <section className="ms-desk-panel">
          <h3 className="ms-sdp-subhead">Emergency card</h3>
          <dl className="ms-hostel-stack">
            <div>
              <dt className="ms-label">Allergies</dt>
              <dd>{profile.allergies || 'None recorded'}</dd>
            </div>
            <div>
              <dt className="ms-label">Chronic conditions</dt>
              <dd>{profile.conditions || 'None recorded'}</dd>
            </div>
            <div>
              <dt className="ms-label">Who to call</dt>
              <dd>{[profile.emergencyName, profile.emergencyPhone].filter(Boolean).join(' · ') || '—'}</dd>
            </div>
          </dl>
        </section>
      ) : (
        <section className="ms-desk-panel">
          {hasRecord(profile) ? (
            <dl className="ms-hostel-stack">
              <div>
                <dt className="ms-label">Blood group</dt>
                <dd>{profile.bloodGroup || '—'}</dd>
              </div>
              <div>
                <dt className="ms-label">Genotype</dt>
                <dd>{profile.genotype || '—'}</dd>
              </div>
              <div>
                <dt className="ms-label">Allergies</dt>
                <dd>{profile.allergies || '—'}</dd>
              </div>
              <div>
                <dt className="ms-label">Conditions</dt>
                <dd>{profile.conditions || '—'}</dd>
              </div>
              <div>
                <dt className="ms-label">Medications</dt>
                <dd>{profile.medications || '—'}</dd>
              </div>
              <div>
                <dt className="ms-label">Doctor / hospital</dt>
                <dd>{[profile.doctorName, profile.hospital].filter(Boolean).join(' · ') || '—'}</dd>
              </div>
              <div>
                <dt className="ms-label">Insurance</dt>
                <dd>{profile.insurance || '—'}</dd>
              </div>
              <div>
                <dt className="ms-label">Emergency</dt>
                <dd>{[profile.emergencyName, profile.emergencyPhone].filter(Boolean).join(' · ') || '—'}</dd>
              </div>
              {profile.notesParent ? (
                <div>
                  <dt className="ms-label">Notes for parents</dt>
                  <dd>{profile.notesParent}</dd>
                </div>
              ) : null}
            </dl>
          ) : (
            <p className="ms-medics-empty">Nothing recorded yet.</p>
          )}
        </section>
      )}
      {profile.limited ? null : (
      <section className="ms-desk-panel">
        <div className="ms-medics-teacher">
          <strong>For teachers</strong>
          {profile.notesStaff ? profile.notesStaff : 'Nothing extra on file for teachers.'}
        </div>
      </section>
      )}
      {caps?.canWriteHealth ? (
        <p>
          <button
            type="button"
            className="ms-led-primary"
            onClick={() => {
              setDraft(profile);
              setRecordOpen(true);
            }}
          >
            Add health record
          </button>
        </p>
      ) : null}

      {profile.limited ? null : (
        <>
          <section className="ms-desk-panel">
            <h3 className="ms-sdp-subhead">Vaccinations</h3>
            {vaccines.length === 0 ? <p className="ms-led-meta">None recorded.</p> : (
              <ul>
                {vaccines.map((v) => (
                  <li key={v.id}>
                    {v.vaccineName} · {v.givenOn}
                  </li>
                ))}
              </ul>
            )}
            {caps?.canWriteHealth ? (
              <form className="ms-store-search" onSubmit={(e) => void addVaccine(e)}>
                <label className="ms-field">
                  <span className="ms-label">Vaccine</span>
                  <input className="ms-input" value={vName} onChange={(e) => setVName(e.target.value)} placeholder="For example, Yellow fever" required />
                </label>
                <label className="ms-field">
                  <span className="ms-label">Date given</span>
                  <input className="ms-input" type="date" value={vOn} onChange={(e) => setVOn(e.target.value)} required />
                </label>
                <button type="submit" className="ms-led-secondary">
                  Add vaccination
                </button>
              </form>
            ) : null}
          </section>
          <section className="ms-desk-panel">
            <h3 className="ms-sdp-subhead">Sickbay visits</h3>
            {sickbay.length === 0 ? <p className="ms-led-meta">No visits.</p> : (
              <div className="ms-table-wrap">
                <table className="ms-hostel-table ms-store-table">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Complaint</th>
                      <th>Action taken</th>
                      <th>Sent home</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sickbay.map((v) => (
                      <tr key={v.id}>
                        <td>
                          {v.visitedOn}
                          {v.visitedAt ? ` · ${v.visitedAt}` : ''}
                        </td>
                        <td>{v.reason}</td>
                        <td>{v.actionTaken ?? v.outcome ?? '—'}</td>
                        <td>{v.sentHome ? 'Yes' : 'No'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {caps?.canWriteSickbay && !visitOpen ? (
              <p>
                <button type="button" className="ms-led-secondary" onClick={() => setVisitOpen(true)}>
                  Record a sickbay visit
                </button>
              </p>
            ) : null}
          </section>
          {caps?.canWriteSickbay && visitOpen ? (
            <section className="ms-desk-panel">
              <SickbayVisitForm
                key={visitFormKey}
                studentName={profile.name}
                studentId={studentId}
                onCancel={() => setVisitOpen(false)}
                onSubmit={addVisit}
              />
            </section>
          ) : null}
        </>
      )}

      {recordOpen && draft ? (
        <Modal title="Health record" onClose={() => setRecordOpen(false)}>
          <form className="ms-hostel-stack" onSubmit={(e) => void saveRecord(e)}>
            <label className="ms-field">
              <span className="ms-label">Blood group</span>
              <select className="ms-input" value={draft.bloodGroup} onChange={(e) => setDraft({ ...draft, bloodGroup: e.target.value })}>
                <option value="">Not recorded</option>
                {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </label>
            <label className="ms-field">
              <span className="ms-label">Genotype</span>
              <input className="ms-input" value={draft.genotype} onChange={(e) => setDraft({ ...draft, genotype: e.target.value })} />
            </label>
            <label className="ms-field">
              <span className="ms-label">Allergies</span>
              <textarea className="ms-input" rows={2} value={draft.allergies} onChange={(e) => setDraft({ ...draft, allergies: e.target.value })} />
            </label>
            <label className="ms-field">
              <span className="ms-label">Conditions</span>
              <textarea className="ms-input" rows={2} value={draft.conditions} onChange={(e) => setDraft({ ...draft, conditions: e.target.value })} />
            </label>
            <label className="ms-field">
              <span className="ms-label">Medications</span>
              <textarea className="ms-input" rows={2} value={draft.medications} onChange={(e) => setDraft({ ...draft, medications: e.target.value })} />
            </label>
            <label className="ms-field">
              <span className="ms-label">Doctor</span>
              <input className="ms-input" value={draft.doctorName} onChange={(e) => setDraft({ ...draft, doctorName: e.target.value })} />
            </label>
            <label className="ms-field">
              <span className="ms-label">Hospital</span>
              <input className="ms-input" value={draft.hospital} onChange={(e) => setDraft({ ...draft, hospital: e.target.value })} />
            </label>
            <label className="ms-field">
              <span className="ms-label">Insurance</span>
              <input className="ms-input" value={draft.insurance} onChange={(e) => setDraft({ ...draft, insurance: e.target.value })} />
            </label>
            <label className="ms-field">
              <span className="ms-label">Emergency name</span>
              <input className="ms-input" value={draft.emergencyName} onChange={(e) => setDraft({ ...draft, emergencyName: e.target.value })} />
            </label>
            <label className="ms-field">
              <span className="ms-label">Emergency phone</span>
              <input className="ms-input" value={draft.emergencyPhone} onChange={(e) => setDraft({ ...draft, emergencyPhone: e.target.value })} />
            </label>
            <label className="ms-field">
              <span className="ms-label">Notes for parents</span>
              <textarea className="ms-input" rows={2} value={draft.notesParent} onChange={(e) => setDraft({ ...draft, notesParent: e.target.value })} />
            </label>
            <label className="ms-field">
              <span className="ms-label">Note for teachers</span>
              <textarea className="ms-input" rows={2} value={draft.notesStaff} onChange={(e) => setDraft({ ...draft, notesStaff: e.target.value })} />
            </label>
            <div className="ms-led-modal-actions">
              <button type="button" className="ms-led-secondary" onClick={() => setRecordOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="ms-led-primary">
                Save
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
