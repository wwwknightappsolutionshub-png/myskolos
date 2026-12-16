'use client';

import { FormEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Alert, SelectMenu } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { AttendanceRegisterAnalytics } from './attendance-analytics-panels';
import { AbsenceReasonSchoolPanel } from './absence-reason-panel';
import './attendance-board.css';

type Klass = {
  id: string;
  name: string;
  academicYearId: string;
  academicYearName: string;
  academicYearStartsOn?: string | null;
  academicYearEndsOn?: string | null;
};
type Status = 'present' | 'absent' | 'late' | 'excused';
type AbsenceReason = 'illness' | 'medical_appointment' | 'family_matter' | 'transport' | 'other';
type Pupil = {
  studentId: string;
  enrolmentId: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  status: Status | null;
  absenceReason?: AbsenceReason | null;
  absenceAuthorised?: boolean | null;
  recordedAt: string | null;
};
type Register = {
  sessionId: string | null;
  classGroupId: string;
  className: string;
  date: string;
  teacherComment: string | null;
  dayWindow: 'future' | 'today' | 'past';
  pupils: Pupil[];
  summary: Record<Status | 'unmarked', number>;
};

const STATUSES: Status[] = ['present', 'absent', 'late', 'excused'];
const ABSENCE_REASONS: { id: AbsenceReason; label: string }[] = [
  { id: 'illness', label: 'Illness' },
  { id: 'medical_appointment', label: 'Medical appointment' },
  { id: 'family_matter', label: 'Family matter' },
  { id: 'transport', label: 'Transport' },
  { id: 'other', label: 'Other' },
];

function todayIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

async function readApiError(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { message?: string; code?: string };
    if (body.message) return body.message;
    if (body.code) return `${fallback} (${body.code})`;
  } catch {
    /* ignore */
  }
  return fallback;
}

export function AttendanceClient({
  canEdit,
  isAdmin,
  classes,
}: {
  canEdit: boolean;
  isAdmin: boolean;
  classes: Klass[];
}) {
  const uid = useId();
  const [classGroupId, setClassGroupId] = useState(() => {
    if (typeof window !== 'undefined') {
      const q = new URLSearchParams(window.location.search).get('classGroupId');
      if (q && classes.some((c) => c.id === q)) return q;
    }
    return classes.length === 1 ? classes[0]!.id : '';
  });
  const [date, setDate] = useState(() => {
    if (typeof window !== 'undefined') {
      const q = new URLSearchParams(window.location.search).get('date');
      if (q && /^\d{4}-\d{2}-\d{2}$/.test(q)) return q;
    }
    return todayIso();
  });
  const [nameFilter, setNameFilter] = useState('');
  const [register, setRegister] = useState<Register | null>(null);
  const [marks, setMarks] = useState<Record<string, Status | ''>>({});
  const [saved, setSaved] = useState<Record<string, Status>>({});
  const [reasons, setReasons] = useState<Record<string, AbsenceReason | ''>>({});
  const [authorised, setAuthorised] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [printStamp, setPrintStamp] = useState('');
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [teacherComment, setTeacherComment] = useState('');
  const [viewTab, setViewTab] = useState<'register' | 'summary' | 'trends' | 'notes' | 'reasons'>('register');

  const selectedClass = classes.find((c) => c.id === classGroupId) ?? null;

  const filteredPupils = useMemo(() => {
    const pupils = register?.pupils ?? [];
    const q = nameFilter.trim().toLowerCase();
    if (!q) return pupils;
    return pupils.filter(
      (p) =>
        p.givenName.toLowerCase().includes(q) ||
        p.familyName.toLowerCase().includes(q) ||
        p.admissionNumber.toLowerCase().includes(q),
    );
  }, [register, nameFilter]);

  async function loadRegister(nextClass = classGroupId, nextDate = date) {
    if (!nextClass || !nextDate) {
      setRegister(null);
      setError(nextClass ? null : 'Select a class, then Apply.');
      return;
    }
    const klass = classes.find((c) => c.id === nextClass);
    if (
      klass?.academicYearStartsOn &&
      klass?.academicYearEndsOn &&
      (nextDate < klass.academicYearStartsOn || nextDate > klass.academicYearEndsOn)
    ) {
      setRegister(null);
      setMarks({});
      setSaved({});
      setError(
        `Date must sit inside the class academic year (${klass.academicYearStartsOn} to ${klass.academicYearEndsOn}).`,
      );
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const params = new URLSearchParams({ classGroupId: nextClass, date: nextDate });
      const res = await browserApi(`/attendance/sessions?${params}`, {
        method: 'GET',
        csrf: false,
      });
      if (!res.ok) {
        setError(await readApiError(res, 'Register could not be loaded. Check class and date.'));
        setRegister(null);
        setMarks({});
        setSaved({});
        return;
      }
      const data = (await res.json()) as { register: Register };
      setRegister(data.register);
      setTeacherComment(data.register.teacherComment ?? '');
      const next: Record<string, Status | ''> = {};
      const confirmed: Record<string, Status> = {};
      const nextReasons: Record<string, AbsenceReason | ''> = {};
      const nextAuth: Record<string, boolean> = {};
      for (const p of data.register.pupils) {
        next[p.studentId] = p.status ?? '';
        if (p.status) confirmed[p.studentId] = p.status;
        nextReasons[p.studentId] = p.absenceReason ?? '';
        nextAuth[p.studentId] = p.absenceAuthorised === true;
      }
      setMarks(next);
      setSaved(confirmed);
      setReasons(nextReasons);
      setAuthorised(nextAuth);
    } finally {
      setBusy(false);
      setLoadedOnce(true);
    }
  }

  const deepLinked = useRef(false);
  useEffect(() => {
    if (deepLinked.current) return;
    if (typeof window === 'undefined') return;
    const q = new URLSearchParams(window.location.search);
    if (!q.get('classGroupId') || !classGroupId) return;
    deepLinked.current = true;
    void loadRegister(classGroupId, date);
  });

  async function applyFilters(e: FormEvent) {
    e.preventDefault();
    await loadRegister();
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!canEdit || !register) return;
    const teacherLocked = !isAdmin;
    const window = register.dayWindow ?? (date > todayIso() ? 'future' : date < todayIso() ? 'past' : 'today');
    if (teacherLocked && window === 'future') {
      setError('You cannot mark attendance ahead of the current school day.');
      return;
    }
    const records =
      teacherLocked && window === 'past'
        ? []
        : Object.entries(marks)
            .filter(([, status]) => status)
            .map(([studentId, status]) => ({
              studentId,
              status: status as Status,
              absenceReason:
                status === 'absent' || status === 'excused' ? reasons[studentId] || null : null,
              absenceAuthorised: status === 'absent' ? authorised[studentId] === true : null,
            }));
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/attendance/sessions', {
        method: 'PUT',
        csrf: true,
        body: JSON.stringify({ classGroupId, date, records, teacherComment }),
      });
      if (!res.ok) {
        setError(await readApiError(res, 'Register was not saved. No partial update was applied.'));
        return;
      }
      const data = (await res.json()) as { register: Register };
      setRegister(data.register);
      setTeacherComment(data.register.teacherComment ?? '');
      const confirmed: Record<string, Status> = {};
      const next: Record<string, Status | ''> = {};
      const nextReasons: Record<string, AbsenceReason | ''> = {};
      const nextAuth: Record<string, boolean> = {};
      for (const p of data.register.pupils) {
        next[p.studentId] = p.status ?? '';
        if (p.status) confirmed[p.studentId] = p.status;
        nextReasons[p.studentId] = p.absenceReason ?? '';
        nextAuth[p.studentId] = p.absenceAuthorised === true;
      }
      setMarks(next);
      setSaved(confirmed);
      setReasons(nextReasons);
      setAuthorised(nextAuth);
      setMessage(window === 'past' && teacherLocked ? 'Comment saved for this date.' : 'Register saved.');
    } finally {
      setBusy(false);
    }
  }

  function markAll(status: Status) {
    if (!register) return;
    setMarks((prev) => {
      const next = { ...prev };
      for (const p of register.pupils) next[p.studentId] = status;
      return next;
    });
  }

  function printRegister() {
    setPrintStamp(new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC');
    window.setTimeout(() => window.print(), 0);
  }

  const summary = register?.summary ?? {
    present: 0,
    absent: 0,
    late: 0,
    excused: 0,
    unmarked: 0,
  };
  const dayWindow =
    register?.dayWindow ??
    (date > todayIso() ? 'future' : date < todayIso() ? 'past' : 'today');
  const teacherLocked = !isAdmin;
  const canMark = canEdit && (!teacherLocked || dayWindow === 'today');
  const canSaveComment = canEdit && teacherLocked && dayWindow === 'past';
  const saveDisabled =
    busy || !register || (teacherLocked && dayWindow === 'future') || (!canMark && !canSaveComment);

  return (
    <div className="ms-att">
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert role="status">{message}</Alert> : null}

      <div className="ms-att-tabs ms-att-no-print" role="tablist" aria-label="Register views">
        {(
          [
            ['register', 'Register'],
            ['summary', 'Summary'],
            ['trends', 'Trends'],
            ['notes', 'Notes'],
            ...(isAdmin ? ([['reasons', 'Absence reasons']] as const) : []),
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={viewTab === id}
            onClick={() => setViewTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {viewTab === 'reasons' ? (
        <section className="ms-att-panel">
          <AbsenceReasonSchoolPanel anchorDate={date} />
        </section>
      ) : null}
      {viewTab !== 'register' && viewTab !== 'reasons' ? (
        <section className="ms-att-panel">
          <AttendanceRegisterAnalytics
            tab={viewTab}
            classGroupId={classGroupId}
            anchorDate={date}
            teacherComment={teacherComment}
            onTeacherCommentChange={setTeacherComment}
            canEditNotes={Boolean(canSaveComment || (canMark && viewTab === 'notes'))}
          />
        </section>
      ) : null}

      {viewTab === 'register' ? (
      <section className="ms-att-panel" aria-labelledby={`${uid}-dir`}>
        <div className="ms-att-panel-head">
          <div className="ms-att-title-row">
            <h2 id={`${uid}-dir`}>Registers</h2>
            <span className="ms-att-count" aria-live="polite">
              {register?.pupils.length ?? 0}
            </span>
          </div>
          <div className="ms-att-head-actions ms-att-no-print">
            <button
              type="button"
              className="ms-att-btn-ghost"
              disabled={busy || !register}
              onClick={printRegister}
            >
              Print
            </button>
            {canEdit ? (
              <button
                type="submit"
                className="ms-att-btn-primary"
                disabled={saveDisabled}
                form={`${uid}-save`}
              >
                {busy ? 'Saving…' : canSaveComment ? 'Save comment' : 'Save register'}
              </button>
            ) : null}
          </div>
        </div>
        <p className="ms-att-section-sub">
          Form and class teachers mark each pupil present, absent, late or excused for today only.
          Future dates stay locked. Past dates keep the original marks; you may add a comment and
          save it. Subject teaching assignments do not grant register access.
        </p>
        {teacherLocked && dayWindow === 'future' && register ? (
          <Alert tone="error">This date is ahead of today. You cannot mark or save it.</Alert>
        ) : null}
        {teacherLocked && dayWindow === 'past' && register ? (
          <Alert>
            Marks for a past day cannot be changed. Add a comment for this date if you need to
            explain something, then save.
          </Alert>
        ) : null}

        <div className="ms-att-summary ms-att-no-print" aria-label="Register summary">
          <span className="ms-att-chip">Present {summary.present}</span>
          <span className="ms-att-chip">Absent {summary.absent}</span>
          <span className="ms-att-chip">Late {summary.late}</span>
          <span className="ms-att-chip">Excused {summary.excused}</span>
          <span className="ms-att-chip ms-att-chip-muted">Unmarked {summary.unmarked}</span>
        </div>

        <div className="ms-att-command ms-att-no-print">
          <form id={`${uid}-load`} className="ms-att-command-find" onSubmit={applyFilters}>
            <div className="ms-att-find-field">
              <label className="ms-att-sr" htmlFor={`${uid}-class`}>
                Class
              </label>
              <SelectMenu id={`${uid}-class`} className="ms-input ms-att-find-select" value={classGroupId} onChange={setClassGroupId} required disabled={busy || classes.length === 0} options={[{ value: "", label: classes.length === 0 ? 'No classes in scope' : 'Select one' }, ...classes.map((c) => ({ value: String(c.id), label: `${c.name} (${c.academicYearName})` }))]} />
            </div>
            <div className="ms-att-find-field">
              <label className="ms-att-sr" htmlFor={`${uid}-date`}>
                Register date
              </label>
              <input
                id={`${uid}-date`}
                className="ms-input ms-att-find-input"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                disabled={busy}
              />
            </div>
            <div className="ms-att-find-field">
              <label className="ms-att-sr" htmlFor={`${uid}-name`}>
                Filter pupil name
              </label>
              <input
                id={`${uid}-name`}
                className="ms-input ms-att-find-input"
                value={nameFilter}
                onChange={(e) => setNameFilter(e.target.value)}
                placeholder="Filter pupil name…"
                autoComplete="off"
                disabled={!register}
              />
            </div>
            <button type="submit" className="ms-att-btn-apply" disabled={busy || !classGroupId}>
              {busy ? 'Loading…' : 'Load register'}
            </button>
          </form>
          {canMark && register ? (
            <div className="ms-att-toolstrip" role="group" aria-label="Bulk mark">
              {STATUSES.map((s) => (
                <button
                  key={s}
                  type="button"
                  className="ms-att-tool"
                  disabled={busy}
                  onClick={() => markAll(s)}
                >
                  All {s}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <form id={`${uid}-save`} onSubmit={save}>
          <div className="ms-att-table-wrap">
            <table className="ms-att-table">
              <thead>
                <tr>
                  <th scope="col">Admission #</th>
                  <th scope="col">Pupil</th>
                  <th scope="col">Status</th>
                  <th scope="col">Absence</th>
                  <th scope="col">Save state</th>
                </tr>
              </thead>
              <tbody>
                {!loadedOnce && busy ? (
                  <tr className="ms-att-empty-row">
                    <td colSpan={5}>
                      <div className="ms-att-empty-board">
                        <p className="ms-att-empty-title">Opening register…</p>
                      </div>
                    </td>
                  </tr>
                ) : !register ? (
                  <tr className="ms-att-empty-row">
                    <td colSpan={5}>
                      <div className="ms-att-empty-board">
                        <p className="ms-att-empty-title">
                          {classes.length === 0
                            ? 'No classes in scope'
                            : 'Load the register to mark daily attendance'}
                        </p>
                        <p className="ms-att-empty-copy">
                          {classes.length === 0
                            ? 'Form teachers only see classes with an active form-teacher assignment.'
                            : 'Choose the class and date, then Load register. Mark each pupil present, absent, late or excused, then Save register.'}
                        </p>
                        {classes.length > 0 && canEdit ? (
                          <button
                            type="submit"
                            form={`${uid}-load`}
                            className="ms-att-btn-primary"
                            disabled={busy || !classGroupId}
                          >
                            Mark daily attendance
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ) : filteredPupils.length === 0 ? (
                  <tr className="ms-att-empty-row">
                    <td colSpan={5}>
                      <div className="ms-att-empty-board">
                        <p className="ms-att-empty-title">
                          {register.pupils.length === 0
                            ? 'No enrolled pupils for this class and date'
                            : 'No pupils match the name filter'}
                        </p>
                        <p className="ms-att-empty-copy">
                          {selectedClass
                            ? `${selectedClass.name} · ${register.date}`
                            : register.date}
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredPupils.map((p) => {
                    const current = marks[p.studentId] ?? '';
                    const persisted = saved[p.studentId];
                    const reasonNow =
                      current === 'absent' || current === 'excused' ? reasons[p.studentId] || '' : '';
                    const authNow = current === 'absent' ? authorised[p.studentId] === true : false;
                    const dirty =
                      (Boolean(current) && current !== persisted) ||
                      reasonNow !== (p.absenceReason ?? '') ||
                      (current === 'absent' && authNow !== (p.absenceAuthorised === true));
                    return (
                      <tr key={p.studentId}>
                        <td className="ms-att-num">{p.admissionNumber}</td>
                        <td>
                          <a className="ms-att-link" href={`/app/students/${p.studentId}`}>
                            <strong>
                              {p.givenName} {p.familyName}
                            </strong>
                          </a>
                        </td>
                        <td>
                          <div
                            className="ms-att-mark"
                            role="radiogroup"
                            aria-label={`Mark ${p.givenName} ${p.familyName}`}
                          >
                            {STATUSES.map((s) => (
                              <button
                                key={s}
                                type="button"
                                role="radio"
                                aria-checked={current === s}
                                className={`ms-att-mark-opt${current === s ? ' is-on' : ''}`}
                                disabled={busy || !canMark}
                                onClick={() =>
                                  setMarks((prev) => ({
                                    ...prev,
                                    [p.studentId]: s,
                                  }))
                                }
                              >
                                {s}
                              </button>
                            ))}
                          </div>
                        </td>
                        <td>
                          {current === 'absent' || current === 'excused' ? (
                            <div className="ms-att-absence">
                              <label className="ms-att-sr" htmlFor={`${uid}-reason-${p.studentId}`}>
                                Absence reason
                              </label>
                              <SelectMenu id={`${uid}-reason-${p.studentId}`} className="ms-input" value={reasons[p.studentId] ?? ''} disabled={busy || !canMark} onChange={(v) => setReasons((prev) => ({
                                    ...prev,
                                    [p.studentId]: v as AbsenceReason | '',
                                  }))} options={[{ value: "", label: "No reason recorded" }, ...ABSENCE_REASONS.map((reason) => ({ value: String(reason.id), label: reason.label }))]} />
                              {current === 'absent' ? (
                                <label className="ms-att-auth">
                                  <input
                                    type="checkbox"
                                    checked={authorised[p.studentId] === true}
                                    disabled={busy || !canMark}
                                    onChange={(e) =>
                                      setAuthorised((prev) => ({
                                        ...prev,
                                        [p.studentId]: e.target.checked,
                                      }))
                                    }
                                  />
                                  Authorised absence
                                </label>
                              ) : (
                                <span className="ms-att-auth">Excused absences are authorised</span>
                              )}
                            </div>
                          ) : (
                            <span className="ms-muted">—</span>
                          )}
                        </td>
                        <td>
                          <span
                            className={`ms-att-pill ${dirty ? 'ms-att-pill-dirty' : persisted ? 'ms-att-pill-saved' : 'ms-att-pill-pending'}`}
                          >
                            {dirty ? 'Unsaved' : persisted ? 'Saved' : 'Not saved'}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {register && (canSaveComment || (isAdmin && canEdit)) ? (
            <div className="ms-att-comment ms-att-no-print">
              <label htmlFor={`${uid}-comment`}>Day comment</label>
              <textarea
                id={`${uid}-comment`}
                className="ms-input"
                rows={3}
                maxLength={500}
                value={teacherComment}
                onChange={(e) => setTeacherComment(e.target.value)}
                disabled={busy || (!canSaveComment && !isAdmin)}
                placeholder={
                  canSaveComment
                    ? 'Explain this past day. Marks stay as recorded.'
                    : 'Optional note for this register'
                }
              />
            </div>
          ) : null}
        </form>

        <p className="ms-att-print-only">
          MySkolOS attendance
          {register ? ` · ${register.className} · ${register.date}` : ''}
          {printStamp ? ` · printed ${printStamp}` : ''} · school-local data
        </p>
      </section>
      ) : null}
    </div>
  );
}

type Offering = {
  offeringId: string;
  classGroupId: string;
  className: string;
  subjectName: string;
};

export function SubjectPeriodAttendanceClient({
  canEdit,
  offerings,
}: {
  canEdit: boolean;
  offerings: Offering[];
}) {
  const uid = useId();
  const [offeringId, setOfferingId] = useState('');
  const [date, setDate] = useState(todayIso);
  const [register, setRegister] = useState<(Register & { subjectName?: string }) | null>(null);
  const [marks, setMarks] = useState<Record<string, Status | ''>>({});
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    if (!offeringId || !date) return;
    setBusy(true);
    setError(null);
    try {
      const params = new URLSearchParams({ offeringId, date });
      const res = await browserApi(`/attendance/subject-period/sessions?${params}`, {
        method: 'GET',
        csrf: false,
      });
      if (!res.ok) {
        setError(await readApiError(res, 'Subject-period register could not be loaded.'));
        setRegister(null);
        return;
      }
      const data = (await res.json()) as { register: Register & { subjectName?: string } };
      setRegister(data.register);
      const next: Record<string, Status | ''> = {};
      for (const p of data.register.pupils) next[p.studentId] = p.status ?? '';
      setMarks(next);
    } finally {
      setBusy(false);
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!canEdit || !register) return;
    const records = Object.entries(marks)
      .filter(([, status]) => status)
      .map(([studentId, status]) => ({ studentId, status: status as Status }));
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/attendance/subject-period/sessions', {
        method: 'PUT',
        csrf: true,
        body: JSON.stringify({ offeringId, date, records }),
      });
      if (!res.ok) {
        setError(await readApiError(res, 'Subject-period register was not saved.'));
        return;
      }
      const data = (await res.json()) as { register: Register & { subjectName?: string } };
      setRegister(data.register);
      const next: Record<string, Status | ''> = {};
      for (const p of data.register.pupils) next[p.studentId] = p.status ?? '';
      setMarks(next);
      setMessage('Subject-period register saved.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ms-att-panel" aria-labelledby={`${uid}-subj`}>
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert role="status">{message}</Alert> : null}
      <div className="ms-att-panel-head">
        <h2 id={`${uid}-subj`}>Subject-period attendance</h2>
      </div>
      <p className="ms-att-section-sub">
        Marks for your assigned subjects. This is in addition to the class daily register.
      </p>
      <form className="ms-att-command-find" onSubmit={(e) => { e.preventDefault(); void load(); }}>
        <SelectMenu className="ms-input ms-att-find-select" value={offeringId} onChange={setOfferingId} disabled={busy || offerings.length === 0} options={[{ value: "", label: "Select one" }, ...offerings.map((o) => ({ value: String(o.offeringId), label: `${o.className} · ${o.subjectName }` }))]} />
        <input
          className="ms-input ms-att-find-input"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          disabled={busy}
        />
        <button type="submit" className="ms-att-btn-apply" disabled={busy || !offeringId}>
          Apply
        </button>
      </form>
      <form onSubmit={(e) => void save(e)}>
        <div className="ms-att-table-wrap">
          <table className="ms-att-table">
            <thead>
              <tr>
                <th scope="col">Admission #</th>
                <th scope="col">Pupil</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {(register?.pupils ?? []).map((p) => (
                <tr key={p.studentId}>
                  <td className="ms-att-num">{p.admissionNumber}</td>
                  <td>
                    {p.givenName} {p.familyName}
                  </td>
                  <td>
                    <SelectMenu className="ms-input ms-att-status" value={marks[p.studentId] ?? ''} disabled={busy || !canEdit} onChange={(v) => setMarks((prev) => ({
                          ...prev,
                          [p.studentId]: v as Status | '',
                        }))} options={[{ value: "", label: "Unmarked" }, ...STATUSES.map((s) => ({ value: String(s), label: s }))]} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {canEdit ? (
          <button className="ms-att-btn-primary" type="submit" disabled={busy || !register}>
            {busy ? 'Saving…' : 'Save register'}
          </button>
        ) : null}
      </form>
    </section>
  );
}
