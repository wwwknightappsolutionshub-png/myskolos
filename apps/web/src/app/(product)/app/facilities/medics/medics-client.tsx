'use client';

import { FormEvent, useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { SickbayVisitForm } from './sickbay-visit-form';
import { ClinicToolsClient } from './clinic-tools-client';

function MedicsModal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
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

type Caps = {
  admin?: boolean;
  healthOfficer?: boolean;
  teacher?: boolean;
  canStaff?: boolean;
  canWriteHealth?: boolean;
  canWriteSickbay?: boolean;
  canWriteBehaviour?: boolean;
  canApproveDiscipline?: boolean;
};

type StudentHit = { id: string; name: string; admissionNumber: string | null };
type StaffHit = { accountId: string; name: string };

type Incident = {
  id: string;
  happenedOn: string;
  title: string;
  body: string;
  createdBy: string;
  students: Array<{ studentId: string; name: string }>;
};

type Discipline = {
  id: string;
  studentName: string;
  actionType: string;
  reasonStaffOnly: string;
  status: string;
  createdAt: string;
};

type Visit = {
  id: string;
  studentName: string;
  visitedOn: string;
  visitedAt: string | null;
  reason: string;
  actionTaken: string | null;
  outcome: string | null;
  sentHome: boolean;
  shareWithParent: boolean;
  medicines: string[];
  hasDocument: boolean;
  createdBy: string;
};

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

type RosterRow = {
  id: string;
  name: string;
  admissionNumber: string | null;
  className: string;
  openedOn: string | null;
  lastUpdated: string | null;
  allergies?: string;
  conditions?: string;
};

export type MedicsTab = 'behaviour' | 'health' | 'sickbay' | 'cards' | 'vaccines' | 'cupboard' | 'excuses';

function formatWhen(value: string | null): string {
  if (!value) return '—';
  return new Date(value).toLocaleString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function MedicsClient({
  initialTab = 'behaviour',
  hideTabs = false,
}: {
  initialTab?: MedicsTab;
  hideTabs?: boolean;
}) {
  const [caps, setCaps] = useState<Caps | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<MedicsTab>(initialTab);

  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [discipline, setDiscipline] = useState<Discipline[]>([]);
  const [happenedOn, setHappenedOn] = useState(todayIso());
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [picked, setPicked] = useState<StudentHit[]>([]);
  const [witnesses, setWitnesses] = useState<StaffHit[]>([]);
  const [stuQ, setStuQ] = useState('');
  const [stuHits, setStuHits] = useState<StudentHit[]>([]);
  const [witQ, setWitQ] = useState('');
  const [witHits, setWitHits] = useState<StaffHit[]>([]);

  const [healthQ, setHealthQ] = useState('');
  const [healthClass, setHealthClass] = useState('');
  const [healthRows, setHealthRows] = useState<RosterRow[]>([]);
  const [classes, setClasses] = useState<Array<{ id: string; name: string }>>([]);

  const [day, setDay] = useState(todayIso());
  const [visits, setVisits] = useState<Visit[]>([]);
  const [sbStudent, setSbStudent] = useState<StudentHit | null>(null);
  const [sbQ, setSbQ] = useState('');
  const [sbHits, setSbHits] = useState<StudentHit[]>([]);
  const [incidentOpen, setIncidentOpen] = useState(false);
  const [visitOpen, setVisitOpen] = useState(false);

  const fail = (message: string) => setError(message);

  const readErr = async (res: Response) => {
    const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
    return data.message ?? data.code ?? 'Request failed';
  };

  const loadCtx = useCallback(async () => {
    const res = await browserApi('/medics/context', { csrf: false });
    if (!res.ok) {
      fail(await readErr(res));
      return;
    }
    const data = (await res.json()) as { caps: Caps; classes?: Array<{ id: string; name: string }> };
    setCaps(data.caps);
    setClasses(data.classes ?? []);
  }, []);

  const loadBehaviour = useCallback(async () => {
    const res = await browserApi('/medics/behaviour', { csrf: false });
    if (!res.ok) {
      fail(await readErr(res));
      return;
    }
    const data = (await res.json()) as { incidents: Incident[]; discipline: Discipline[] };
    setIncidents(data.incidents);
    setDiscipline(data.discipline);
  }, []);

  const loadSickbay = useCallback(async (on: string) => {
    const res = await browserApi(`/medics/sickbay?date=${encodeURIComponent(on)}`, { csrf: false });
    if (!res.ok) {
      fail(await readErr(res));
      return;
    }
    const data = (await res.json()) as { visits: Visit[] };
    setVisits(data.visits);
  }, []);

  useEffect(() => {
    void loadCtx().then(() => {
      if (initialTab === 'health') return loadHealthRoster();
      if (initialTab === 'sickbay') return loadSickbay(todayIso());
      if (initialTab === 'behaviour') return loadBehaviour();
      return undefined;
    });
  }, [loadCtx, loadBehaviour, loadSickbay, initialTab]);

  async function searchStudents(q: string, setter: (rows: StudentHit[]) => void) {
    if (!q.trim()) {
      setter([]);
      return;
    }
    const res = await browserApi(`/medics/students?q=${encodeURIComponent(q)}`, { csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as { students: StudentHit[] };
    setter(data.students);
  }

  async function searchStaff(q: string) {
    if (!q.trim()) {
      setWitHits([]);
      return;
    }
    const res = await browserApi(`/medics/staff?q=${encodeURIComponent(q)}`, { csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as { staff: StaffHit[] };
    setWitHits(data.staff);
  }

  async function loadHealthRoster(next?: { q?: string; classGroupId?: string }) {
    const q = next?.q ?? healthQ;
    const classGroupId = next?.classGroupId ?? healthClass;
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (classGroupId) params.set('classGroupId', classGroupId);
    const qs = params.toString();
    const res = await browserApi(qs ? `/medics/health-roster?${qs}` : '/medics/health-roster', { csrf: false });
    if (!res.ok) {
      fail(await readErr(res));
      return;
    }
    const data = (await res.json()) as { students: RosterRow[] };
    setHealthRows(data.students);
  }

  async function saveIncident(e: FormEvent) {
    e.preventDefault();
    const res = await browserApi('/medics/behaviour/incidents', {
      method: 'POST',
      body: JSON.stringify({
        happenedOn,
        title,
        body,
        studentIds: picked.map((s) => s.id),
        witnessAccountIds: witnesses.map((w) => w.accountId),
      }),
    });
    if (!res.ok) {
      fail(await readErr(res));
      return;
    }
    const data = (await res.json()) as { incidents: Incident[]; discipline: Discipline[] };
    setIncidents(data.incidents);
    setDiscipline(data.discipline);
    setTitle('');
    setBody('');
    setPicked([]);
    setWitnesses([]);
    setIncidentOpen(false);
  }

  async function decide(id: string, decision: 'approved' | 'rejected') {
    const res = await browserApi(`/medics/discipline/${id}/decide`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    });
    if (!res.ok) {
      fail(await readErr(res));
      return;
    }
    const data = (await res.json()) as { incidents: Incident[]; discipline: Discipline[] };
    setIncidents(data.incidents);
    setDiscipline(data.discipline);
  }

  async function addVisit(fd: FormData) {
    if (!sbStudent) return;
    const res = await browserApi('/medics/sickbay', { method: 'POST', body: fd });
    if (!res.ok) {
      fail(await readErr(res));
      return;
    }
    const data = (await res.json()) as { visits: Visit[] };
    setVisits(data.visits);
    setSbStudent(null);
    setSbQ('');
    setVisitOpen(false);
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
      {hideTabs ? null : (
      <div className="ms-perf-pills" role="tablist">
        <button type="button" className={tab === 'behaviour' ? 'ms-perf-pill ms-perf-pill--on' : 'ms-perf-pill'} onClick={() => { setTab('behaviour'); void loadBehaviour(); }}>
          Behaviour
        </button>
        <button
          type="button"
          className={tab === 'health' ? 'ms-perf-pill ms-perf-pill--on' : 'ms-perf-pill'}
          onClick={() => {
            setTab('health');
            void loadHealthRoster();
          }}
        >
          Health
        </button>
        <button
          type="button"
          className={tab === 'sickbay' ? 'ms-perf-pill ms-perf-pill--on' : 'ms-perf-pill'}
          onClick={() => {
            setTab('sickbay');
            void loadSickbay(day);
          }}
        >
          Sickbay
        </button>
        <button type="button" className={tab === 'cards' ? 'ms-perf-pill ms-perf-pill--on' : 'ms-perf-pill'} onClick={() => setTab('cards')}>
          Allergy cards
        </button>
        <button
          type="button"
          className={tab === 'vaccines' ? 'ms-perf-pill ms-perf-pill--on' : 'ms-perf-pill'}
          onClick={() => setTab('vaccines')}
        >
          Vaccinations
        </button>
        {caps?.canWriteSickbay ? (
          <button
            type="button"
            className={tab === 'cupboard' ? 'ms-perf-pill ms-perf-pill--on' : 'ms-perf-pill'}
            onClick={() => setTab('cupboard')}
          >
            First-aid cupboard
          </button>
        ) : null}
        <button
          type="button"
          className={tab === 'excuses' ? 'ms-perf-pill ms-perf-pill--on' : 'ms-perf-pill'}
          onClick={() => setTab('excuses')}
        >
          PE excuses
        </button>
      </div>
      )}

      {tab === 'behaviour' ? (
        <>
          <section className="ms-desk-panel">
            <div className="ms-transport-alertrow">
              <div>
                <h3 className="ms-sdp-subhead" style={{ margin: 0 }}>
                  Incidents
                </h3>
                <p className="ms-led-meta">Discipline decisions, and incidents involving more than one student.</p>
              </div>
              {caps?.canWriteBehaviour ? (
                <button type="button" className="ms-led-primary" onClick={() => setIncidentOpen(true)}>
                  + Add New
                </button>
              ) : null}
            </div>
            <div className="ms-table-wrap">
              <table className="ms-hostel-table ms-store-table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Title</th>
                    <th>Students</th>
                    <th>Recorded by</th>
                  </tr>
                </thead>
                <tbody>
                  {incidents.length === 0 ? (
                    <tr>
                      <td colSpan={4}>No incidents recorded yet.</td>
                    </tr>
                  ) : (
                    incidents.map((row) => (
                      <tr key={row.id}>
                        <td>{row.happenedOn}</td>
                        <td>
                          {row.title}
                          <div className="ms-led-meta">{row.body}</div>
                        </td>
                        <td>{row.students.map((s) => s.name).join(', ')}</td>
                        <td>{row.createdBy}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="ms-desk-panel">
            <h3 className="ms-sdp-subhead">Waiting for a decision</h3>
            <p className="ms-led-meta">Proposed discipline actions. School admin approves or rejects. Propose one from a student’s Behaviour tab.</p>
            <div className="ms-table-wrap">
              <table className="ms-hostel-table ms-store-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Action</th>
                    <th>Reason</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {discipline.length === 0 ? (
                    <tr>
                      <td colSpan={4}>Nothing is waiting for a decision.</td>
                    </tr>
                  ) : (
                    discipline.map((row) => (
                      <tr key={row.id}>
                        <td>{row.studentName}</td>
                        <td style={{ textTransform: 'capitalize' }}>{row.actionType}</td>
                        <td>{row.reasonStaffOnly}</td>
                        <td>
                          {caps?.canApproveDiscipline ? (
                            <div className="ms-store-actions">
                              <button type="button" className="ms-led-primary" onClick={() => void decide(row.id, 'approved')}>
                                Approve
                              </button>
                              <button type="button" className="ms-led-secondary" onClick={() => void decide(row.id, 'rejected')}>
                                Reject
                              </button>
                            </div>
                          ) : (
                            'Waiting for school admin'
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {incidentOpen ? (
            <MedicsModal title="New incident" onClose={() => setIncidentOpen(false)}>
              <form className="ms-hostel-stack" onSubmit={(e) => void saveIncident(e)}>
                <label className="ms-field">
                  <span className="ms-label">When</span>
                  <input className="ms-input" type="date" required value={happenedOn} onChange={(e) => setHappenedOn(e.target.value)} />
                </label>
                <label className="ms-field">
                  <span className="ms-label">Title</span>
                  <input className="ms-input" value={title} onChange={(e) => setTitle(e.target.value)} required />
                </label>
                <label className="ms-field">
                  <span className="ms-label">What happened</span>
                  <textarea className="ms-input" rows={4} value={body} onChange={(e) => setBody(e.target.value)} required />
                </label>
                <div className="ms-store-suggest">
                  <label className="ms-field">
                    <span className="ms-label">Students</span>
                    <input
                      className="ms-input"
                      value={stuQ}
                      onChange={(e) => {
                        setStuQ(e.target.value);
                        void searchStudents(e.target.value, setStuHits);
                      }}
                      placeholder="Name or admission number"
                    />
                  </label>
                  {stuHits.length > 0 ? (
                    <ul>
                      {stuHits.map((s) => (
                        <li key={s.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setPicked((cur) => (cur.some((x) => x.id === s.id) ? cur : [...cur, s]));
                              setStuQ('');
                              setStuHits([]);
                            }}
                          >
                            {s.name}
                            {s.admissionNumber ? ` · ${s.admissionNumber}` : ''}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <p className="ms-led-meta">{picked.map((s) => s.name).join(', ') || 'No students selected.'}</p>
                </div>
                <div className="ms-store-suggest">
                  <label className="ms-field">
                    <span className="ms-label">Witnesses</span>
                    <input
                      className="ms-input"
                      value={witQ}
                      onChange={(e) => {
                        setWitQ(e.target.value);
                        void searchStaff(e.target.value);
                      }}
                      placeholder="Staff name"
                    />
                  </label>
                  {witHits.length > 0 ? (
                    <ul>
                      {witHits.map((s) => (
                        <li key={s.accountId}>
                          <button
                            type="button"
                            onClick={() => {
                              setWitnesses((cur) =>
                                cur.some((x) => x.accountId === s.accountId) ? cur : [...cur, s],
                              );
                              setWitQ('');
                              setWitHits([]);
                            }}
                          >
                            {s.name}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <p className="ms-led-meta">{witnesses.map((s) => s.name).join(', ') || 'Optional.'}</p>
                </div>
                <div className="ms-led-modal-actions">
                  <button type="button" className="ms-led-secondary" onClick={() => setIncidentOpen(false)}>
                    Cancel
                  </button>
                  <button type="submit" className="ms-led-primary">
                    Record incident
                  </button>
                </div>
              </form>
            </MedicsModal>
          ) : null}
        </>
      ) : null}

      {tab === 'health' ? (
        <>
          <section className="ms-desk-panel">
            <form
              className="ms-store-search ms-store-search--health"
              onSubmit={(e) => {
                e.preventDefault();
                void loadHealthRoster();
              }}
            >
              <label className="ms-field">
                <span className="ms-label">Search</span>
                <input
                  className="ms-input"
                  value={healthQ}
                  onChange={(e) => {
                    const value = e.target.value;
                    setHealthQ(value);
                    void loadHealthRoster({ q: value });
                  }}
                  placeholder="Name or admission number"
                />
              </label>
              <label className="ms-field">
                <span className="ms-label">Class</span>
                <select
                  className="ms-input"
                  value={healthClass}
                  onChange={(e) => {
                    const value = e.target.value;
                    setHealthClass(value);
                    void loadHealthRoster({ classGroupId: value });
                  }}
                >
                  <option value="">All classes</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            </form>
          </section>
          <section className="ms-desk-panel">
            <div className="ms-table-wrap">
              <table className="ms-hostel-table ms-store-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Allergies / conditions</th>
                    <th>Opened</th>
                    <th>Last updated</th>
                  </tr>
                </thead>
                <tbody>
                  {healthRows.length === 0 ? (
                    <tr>
                      <td colSpan={4}>No students match these filters.</td>
                    </tr>
                  ) : (
                    healthRows.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <Link className="ms-transport-link" href={`/app/facilities/medics/health/${row.id}`}>
                            {row.name}
                          </Link>
                          <div className="ms-led-meta">
                            {[row.admissionNumber, row.className].filter((v) => v && v !== '—').join(' · ')}
                          </div>
                        </td>
                        <td>
                          {[row.allergies, row.conditions].filter(Boolean).join(' · ') || '—'}
                        </td>
                        <td>{formatWhen(row.openedOn)}</td>
                        <td>{formatWhen(row.lastUpdated)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}

      {tab === 'sickbay' ? (
        <>
          <section className="ms-desk-panel">
            <form
              className="ms-medics-daybar"
              onSubmit={(e) => {
                e.preventDefault();
                void loadSickbay(day);
              }}
            >
              <label className="ms-field">
                <span className="ms-label">Day</span>
                <input className="ms-input" type="date" value={day} onChange={(e) => setDay(e.target.value)} />
              </label>
              <button type="submit" className="ms-led-secondary">
                Show log
              </button>
              {caps?.canWriteSickbay ? (
                <button type="button" className="ms-led-primary" onClick={() => setVisitOpen(true)}>
                  + Add New
                </button>
              ) : null}
            </form>
          </section>
          {visitOpen && caps?.canWriteSickbay ? (
            <MedicsModal
              title={sbStudent ? `Sickbay visit: ${sbStudent.name}` : 'Record a sickbay visit'}
              onClose={() => {
                setVisitOpen(false);
                setSbStudent(null);
                setSbQ('');
              }}
            >
              {!sbStudent ? (
                <div className="ms-store-suggest">
                  <label className="ms-field">
                    <span className="ms-label">Student</span>
                    <input
                      className="ms-input"
                      value={sbQ}
                      onChange={(e) => {
                        setSbQ(e.target.value);
                        void searchStudents(e.target.value, setSbHits);
                      }}
                      placeholder="Name or admission number"
                    />
                  </label>
                  {sbHits.length > 0 ? (
                    <ul>
                      {sbHits.map((s) => (
                        <li key={s.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setSbStudent(s);
                              setSbQ(s.name);
                              setSbHits([]);
                            }}
                          >
                            {s.name}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <div className="ms-led-modal-actions">
                    <button type="button" className="ms-led-secondary" onClick={() => setVisitOpen(false)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <SickbayVisitForm
                  studentName={sbStudent.name}
                  studentId={sbStudent.id}
                  defaultDay={day}
                  showHeading={false}
                  onCancel={() => {
                    setVisitOpen(false);
                    setSbStudent(null);
                    setSbQ('');
                  }}
                  onSubmit={addVisit}
                />
              )}
            </MedicsModal>
          ) : null}
          <section className="ms-desk-panel">
            <div className="ms-table-wrap">
              <table className="ms-hostel-table ms-store-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Student</th>
                    <th>Complaint</th>
                    <th>Action taken</th>
                    <th>Sent home</th>
                    <th>Document</th>
                  </tr>
                </thead>
                <tbody>
                  {visits.length === 0 ? (
                    <tr>
                      <td colSpan={6}>No visits on this day.</td>
                    </tr>
                  ) : (
                    visits.map((v) => (
                      <tr key={v.id}>
                        <td>{v.visitedAt ?? '—'}</td>
                        <td>{v.studentName}</td>
                        <td>{v.reason}</td>
                        <td>{v.actionTaken ?? v.outcome ?? '—'}</td>
                        <td>{v.sentHome ? 'Yes' : 'No'}</td>
                        <td>
                          {v.hasDocument ? (
                            <a className="ms-transport-link" href={`/api/v1/medics/sickbay/${v.id}/document`}>
                              Open
                            </a>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}

      {tab === 'cards' || tab === 'vaccines' || tab === 'cupboard' || tab === 'excuses' ? (
        <ClinicToolsClient tab={tab} caps={caps} onError={setError} />
      ) : null}
    </div>
  );
}
