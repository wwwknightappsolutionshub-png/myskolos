'use client';

import { FormEvent, useId, useMemo, useState } from 'react';
import { Alert, SelectMenu } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type PeriodKind = 'lesson' | 'break' | 'assembly' | 'other';
type BellPeriod = {
  id: string;
  sortOrder: number;
  name: string;
  kind: PeriodKind | string;
  startsAt: string;
  endsAt: string;
};
type BellSchedule = { id: string; weekDays: number[]; periods: BellPeriod[] };
type Year = { id: string; name: string; isCurrent?: boolean };
type Term = { id: string; name: string; academicYearId: string; isCurrent?: boolean };
type Klass = { id: string; name: string; academicYearId: string };
type Slot = {
  id: string;
  bellPeriodId: string;
  weekday: number;
  activityLabel: string | null;
  subjectId: string | null;
  staffProfileId: string | null;
  roomId: string | null;
  subjectName: string | null;
  teacherName: string | null;
  roomName: string | null;
  roomCode: string | null;
};
type Room = { id: string; name: string; code: string; capacity: number | null; active: boolean };
type SubjectOpt = { id: string; code: string; name: string; active: boolean };
type StaffOpt = { id: string; givenName: string; familyName: string };
type Timetable = {
  id: string;
  classGroupId: string;
  academicYearId: string;
  termId: string | null;
  status: 'draft' | 'published';
  slots: Slot[];
};

const DAY_LABELS: Array<{ day: number; label: string }> = [
  { day: 1, label: 'Monday' },
  { day: 2, label: 'Tuesday' },
  { day: 3, label: 'Wednesday' },
  { day: 4, label: 'Thursday' },
  { day: 5, label: 'Friday' },
  { day: 6, label: 'Saturday' },
  { day: 7, label: 'Sunday' },
];

const KINDS: PeriodKind[] = ['lesson', 'break', 'assembly', 'other'];

function newLocalId() {
  return `local-${Math.random().toString(36).slice(2, 10)}`;
}

function defaultPeriods(): BellPeriod[] {
  return [
    {
      id: newLocalId(),
      sortOrder: 1,
      name: 'Period 1',
      kind: 'lesson',
      startsAt: '08:00',
      endsAt: '08:40',
    },
    {
      id: newLocalId(),
      sortOrder: 2,
      name: 'Break',
      kind: 'break',
      startsAt: '08:40',
      endsAt: '09:00',
    },
    {
      id: newLocalId(),
      sortOrder: 3,
      name: 'Period 2',
      kind: 'lesson',
      startsAt: '09:00',
      endsAt: '09:40',
    },
  ];
}

export function TimesheetClient({
  initialBell,
  years,
  terms,
  classes,
}: {
  initialBell: BellSchedule;
  years: Year[];
  terms: Term[];
  classes: Klass[];
}) {
  const uid = useId();
  const [tab, setTab] = useState<'bell' | 'timetable' | 'rooms' | 'substitutions'>('bell');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [weekDays, setWeekDays] = useState<number[]>(
    initialBell.weekDays.length ? initialBell.weekDays : [1, 2, 3, 4, 5],
  );
  const [periods, setPeriods] = useState<BellPeriod[]>(
    initialBell.periods.length ? initialBell.periods : defaultPeriods(),
  );
  const [bellSaved, setBellSaved] = useState(initialBell);

  const currentYear = years.find((y) => y.isCurrent) ?? years[0] ?? null;
  const [yearId, setYearId] = useState(currentYear?.id ?? '');
  const yearTerms = useMemo(
    () => terms.filter((t) => t.academicYearId === yearId),
    [terms, yearId],
  );
  const currentTerm = yearTerms.find((t) => t.isCurrent) ?? yearTerms[0] ?? null;
  const [termId, setTermId] = useState(currentTerm?.id ?? '');
  const yearClasses = useMemo(
    () => classes.filter((c) => c.academicYearId === yearId),
    [classes, yearId],
  );
  const [classId, setClassId] = useState(yearClasses[0]?.id ?? '');
  const [viewScope, setViewScope] = useState<'year' | 'term'>('year');
  const [bundle, setBundle] = useState<{
    wholeYear: Timetable | null;
    term: Timetable | null;
    active: Timetable | null;
    scope: 'year' | 'term' | 'none';
    bell: BellSchedule;
  } | null>(null);

  const [rooms, setRooms] = useState<Room[]>([]);
  const [subjects, setSubjects] = useState<SubjectOpt[]>([]);
  const [staff, setStaff] = useState<StaffOpt[]>([]);
  const [roomName, setRoomName] = useState('');
  const [roomCode, setRoomCode] = useState('');
  const [slotEdit, setSlotEdit] = useState<{
    timetableId: string;
    bellPeriodId: string;
    weekday: number;
    label: string;
    subjectId: string;
    staffProfileId: string;
    roomId: string;
  } | null>(null);
  type SubstitutionRow = {
    id: string;
    onDate: string;
    status: 'active' | 'cancelled';
    className: string;
    bellPeriodName: string;
    plannedTeacherName: string | null;
    coverTeacherName: string;
    coverRoomName: string | null;
    reason: string | null;
  };
  const [subDate, setSubDate] = useState('');
  const [subSlotId, setSubSlotId] = useState('');
  const [subCoverId, setSubCoverId] = useState('');
  const [subRoomId, setSubRoomId] = useState('');
  const [subReason, setSubReason] = useState('');
  const [substitutions, setSubstitutions] = useState<SubstitutionRow[]>([]);

  const selectedClass = yearClasses.find((c) => c.id === classId) ?? null;
  const selectedTerm = yearTerms.find((t) => t.id === termId) ?? null;
  const selectedYear = years.find((y) => y.id === yearId) ?? null;

  const activeCovers = useMemo(
    () => substitutions.filter((row) => row.status === 'active').length,
    [substitutions],
  );

  function toggleDay(day: number) {
    setWeekDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b),
    );
  }

  function updatePeriod(id: string, patch: Partial<BellPeriod>) {
    setPeriods((rows) => rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  function movePeriod(id: string, dir: -1 | 1) {
    setPeriods((rows) => {
      const idx = rows.findIndex((r) => r.id === id);
      const next = idx + dir;
      if (idx < 0 || next < 0 || next >= rows.length) return rows;
      const copy = [...rows];
      const tmp = copy[idx]!;
      copy[idx] = copy[next]!;
      copy[next] = tmp;
      return copy.map((r, i) => ({ ...r, sortOrder: i + 1 }));
    });
  }

  function removePeriod(id: string) {
    setPeriods((rows) =>
      rows.filter((r) => r.id !== id).map((r, i) => ({ ...r, sortOrder: i + 1 })),
    );
  }

  function addPeriod() {
    setPeriods((rows) => {
      const last = rows[rows.length - 1];
      const startsAt = last?.endsAt ?? '08:00';
      const [h, m] = startsAt.split(':').map(Number);
      const endMin = (h ?? 8) * 60 + (m ?? 0) + 40;
      const endsAt = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`;
      return [
        ...rows,
        {
          id: newLocalId(),
          sortOrder: rows.length + 1,
          name: `Period ${rows.length + 1}`,
          kind: 'lesson',
          startsAt,
          endsAt,
        },
      ];
    });
  }

  async function saveBell(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/timesheet/bell-schedule', {
        method: 'PUT',
        csrf: true,
        body: JSON.stringify({
          weekDays,
          periods: periods.map((p) => ({
            id: p.id.startsWith('local-') ? undefined : p.id,
            name: p.name,
            kind: p.kind,
            startsAt: p.startsAt,
            endsAt: p.endsAt,
          })),
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        setError(body.message ?? 'Bell schedule was not saved.');
        return;
      }
      const data = (await res.json()) as { schedule: BellSchedule };
      setBellSaved(data.schedule);
      setWeekDays(data.schedule.weekDays);
      setPeriods(data.schedule.periods);
      setMessage('Bell schedule saved. Class timesheets use these periods.');
    } finally {
      setBusy(false);
    }
  }

  async function loadTimetable(nextYear = yearId, nextClass = classId, nextTerm = termId) {
    if (!nextYear || !nextClass) {
      setBundle(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        academicYearId: nextYear,
        classGroupId: nextClass,
      });
      if (nextTerm) params.set('termId', nextTerm);
      const res = await browserApi(`/timesheet/timetable?${params}`, {
        method: 'GET',
        csrf: false,
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        setError(body.message ?? 'Unable to load class timesheet.');
        setBundle(null);
        return;
      }
      const data = (await res.json()) as {
        bell: BellSchedule;
        wholeYear: Timetable | null;
        term: Timetable | null;
        active: Timetable | null;
        scope: 'year' | 'term' | 'none';
        rooms?: Room[];
        subjects?: SubjectOpt[];
        staff?: StaffOpt[];
      };
      setBundle(data);
      setBellSaved(data.bell);
      if (data.rooms) setRooms(data.rooms);
      if (data.subjects) setSubjects(data.subjects);
      if (data.staff) setStaff(data.staff);
      if (data.scope === 'term') setViewScope('term');
      else if (data.scope === 'year') setViewScope('year');
    } finally {
      setBusy(false);
    }
  }

  async function createTimetable(mode: 'empty' | 'copy_year', forTerm: boolean) {
    if (!yearId || !classId) return;
    if (forTerm && !termId) {
      setError('Select a term first.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/timesheet/timetable', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          academicYearId: yearId,
          classGroupId: classId,
          termId: forTerm ? termId : null,
          mode,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
        setError(body.message ?? body.code ?? 'Timesheet was not created.');
        return;
      }
      setMessage(forTerm ? 'Term timesheet created.' : 'Whole-year timesheet created.');
      setViewScope(forTerm ? 'term' : 'year');
      await loadTimetable();
    } finally {
      setBusy(false);
    }
  }

  async function removeTimetable(timetableId: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/timesheet/timetable/${timetableId}`, {
        method: 'DELETE',
        csrf: true,
      });
      if (!res.ok && res.status !== 204) {
        setError('Timesheet was not deleted.');
        return;
      }
      setMessage('Timesheet deleted.');
      await loadTimetable();
    } finally {
      setBusy(false);
    }
  }

  async function saveSlot() {
    if (!slotEdit) return;
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi(`/timesheet/timetable/${slotEdit.timetableId}/slots`, {
        method: 'PUT',
        csrf: true,
        body: JSON.stringify({
          bellPeriodId: slotEdit.bellPeriodId,
          weekday: slotEdit.weekday,
          activityLabel: slotEdit.label.trim() || null,
          subjectId: slotEdit.subjectId || null,
          staffProfileId: slotEdit.staffProfileId || null,
          roomId: slotEdit.roomId || null,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
        setError(body.message ?? body.code ?? 'Slot was not saved.');
        return;
      }
      setSlotEdit(null);
      await loadTimetable();
    } finally {
      setBusy(false);
    }
  }

  const displayedTt = viewScope === 'term' ? (bundle?.term ?? null) : (bundle?.wholeYear ?? null);
  const gridDays = (bundle?.bell.weekDays ?? bellSaved.weekDays).filter((d) => d >= 1 && d <= 7);
  const gridPeriods = bundle?.bell.periods ?? bellSaved.periods;

  function findSlot(tt: Timetable, periodId: string, weekday: number) {
    return tt.slots.find((s) => s.bellPeriodId === periodId && s.weekday === weekday) ?? null;
  }

  function slotLabel(tt: Timetable, periodId: string, weekday: number) {
    const s = findSlot(tt, periodId, weekday);
    if (!s) return null;
    const parts = [s.subjectName, s.teacherName, s.roomName || s.roomCode].filter(Boolean);
    if (parts.length) return parts.join(' · ');
    return s.activityLabel;
  }

  async function loadSubstitutions() {
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi('/timetable/substitutions', { method: 'GET', csrf: false });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        setError(body.message ?? 'Unable to load substitutions.');
        return;
      }
      const data = (await res.json()) as { substitutions: SubstitutionRow[] };
      setSubstitutions(data.substitutions);
    } finally {
      setBusy(false);
    }
  }

  async function createSubstitution(e: FormEvent) {
    e.preventDefault();
    if (!subSlotId || !subDate || !subCoverId) {
      setError('Choose the lesson, date and covering teacher.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/timetable/substitutions', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          slotId: subSlotId,
          onDate: subDate,
          coverStaffProfileId: subCoverId,
          coverRoomId: subRoomId || null,
          reason: subReason || null,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
        setError(body.message ?? body.code ?? 'Substitution was not created.');
        return;
      }
      setMessage('Cover teacher saved for that date. The weekly timesheet is unchanged.');
      setSubReason('');
      await loadSubstitutions();
    } finally {
      setBusy(false);
    }
  }

  async function cancelSubstitution(id: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(`/timetable/substitutions/${id}/cancel`, {
        method: 'POST',
        csrf: true,
        body: '{}',
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
        setError(body.message ?? body.code ?? 'Substitution was not cancelled.');
        return;
      }
      setMessage('Substitution cancelled. Families no longer see that cover.');
      await loadSubstitutions();
    } finally {
      setBusy(false);
    }
  }

  async function publishTimetable(timetableId: string, published: boolean) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi(
        `/timesheet/timetable/${timetableId}/${published ? 'publish' : 'unpublish'}`,
        { method: 'POST', csrf: true, body: '{}' },
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
        setError(body.message ?? body.code ?? 'Publish was not applied.');
        return;
      }
      setMessage(
        published ? 'Timesheet published to the family portal.' : 'Timesheet unpublished.',
      );
      await loadTimetable();
    } finally {
      setBusy(false);
    }
  }

  async function addRoom(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi('/timesheet/rooms', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ name: roomName.trim(), code: roomCode.trim() }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        setError(body.message ?? 'Room was not created.');
        return;
      }
      setRoomName('');
      setRoomCode('');
      setMessage('Teaching room saved.');
      await loadTimetable();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ms-tt">
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert role="status">{message}</Alert> : null}

      <div className="ms-tt-tabs ms-tt-no-print" role="tablist" aria-label="Timesheet sections">
        <button
          type="button"
          role="tab"
          className={`ms-tt-tab${tab === 'bell' ? ' ms-tt-tab-on' : ''}`}
          aria-selected={tab === 'bell'}
          onClick={() => setTab('bell')}
        >
          Bell schedule
        </button>
        <button
          type="button"
          role="tab"
          className={`ms-tt-tab${tab === 'timetable' ? ' ms-tt-tab-on' : ''}`}
          aria-selected={tab === 'timetable'}
          onClick={() => {
            setTab('timetable');
            void loadTimetable();
          }}
        >
          Class timesheet
        </button>
        <button
          type="button"
          role="tab"
          className={`ms-tt-tab${tab === 'rooms' ? ' ms-tt-tab-on' : ''}`}
          aria-selected={tab === 'rooms'}
          onClick={() => {
            setTab('rooms');
            void (async () => {
              const res = await browserApi('/timesheet/rooms', { method: 'GET', csrf: false });
              if (!res.ok) return;
              const data = (await res.json()) as { rooms: Room[] };
              setRooms(data.rooms);
            })();
          }}
        >
          Rooms
        </button>
        <button
          type="button"
          role="tab"
          className={`ms-tt-tab${tab === 'substitutions' ? ' ms-tt-tab-on' : ''}`}
          aria-selected={tab === 'substitutions'}
          onClick={() => {
            setTab('substitutions');
            void loadTimetable();
            void loadSubstitutions();
          }}
        >
          Substitutions
        </button>
      </div>

      {tab === 'bell' ? (
        <section className="ms-tt-panel" aria-labelledby={`${uid}-bell`}>
          <h2 id={`${uid}-bell`}>Bell schedule</h2>
          <p className="ms-tt-sub">
            The periods of the school day, shared by every class. Build class timesheets on the
            Class timesheet tab after saving.
          </p>

          <form onSubmit={saveBell} className="ms-tt-stack">
            <fieldset className="ms-tt-card">
              <legend>School week</legend>
              <div className="ms-tt-days">
                {DAY_LABELS.map((d) => (
                  <label key={d.day} className="ms-tt-day">
                    <input
                      type="checkbox"
                      checked={weekDays.includes(d.day)}
                      onChange={() => toggleDay(d.day)}
                      disabled={busy}
                    />
                    {d.label}
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="ms-tt-card">
              <legend>Periods</legend>
              <div className="ms-tt-period-head" aria-hidden="true">
                <span>Name</span>
                <span>Kind</span>
                <span>Starts</span>
                <span>Ends</span>
                <span />
              </div>
              {periods.map((p, index) => (
                <div key={p.id} className="ms-tt-period-row">
                  <input
                    className="ms-input"
                    value={p.name}
                    disabled={busy}
                    aria-label={`Period ${index + 1} name`}
                    onChange={(e) => updatePeriod(p.id, { name: e.target.value })}
                  />
                  <SelectMenu className="ms-input" value={p.kind} disabled={busy} aria-label={`Period ${index + 1} kind`} onChange={(v) => updatePeriod(p.id, { kind: v })} options={[...KINDS.map((k) => ({ value: String(k), label: k[0]!.toUpperCase() + k.slice(1) }))]} />
                  <input
                    className="ms-input"
                    type="time"
                    value={p.startsAt}
                    disabled={busy}
                    aria-label={`Period ${index + 1} starts`}
                    onChange={(e) => updatePeriod(p.id, { startsAt: e.target.value })}
                  />
                  <input
                    className="ms-input"
                    type="time"
                    value={p.endsAt}
                    disabled={busy}
                    aria-label={`Period ${index + 1} ends`}
                    onChange={(e) => updatePeriod(p.id, { endsAt: e.target.value })}
                  />
                  <div className="ms-tt-period-actions">
                    <button
                      type="button"
                      className="ms-tt-icon-btn"
                      disabled={busy || index === 0}
                      onClick={() => movePeriod(p.id, -1)}
                      aria-label="Move up"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="ms-tt-icon-btn"
                      disabled={busy || index === periods.length - 1}
                      onClick={() => movePeriod(p.id, 1)}
                      aria-label="Move down"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="ms-tt-icon-btn"
                      disabled={busy || periods.length <= 1}
                      onClick={() => removePeriod(p.id)}
                      aria-label="Delete period"
                    >
                      ×
                    </button>
                  </div>
                </div>
              ))}
              <div className="ms-tt-period-foot">
                <button
                  type="button"
                  className="ms-tt-btn-ghost"
                  disabled={busy}
                  onClick={addPeriod}
                >
                  + Add period
                </button>
                <button type="submit" className="ms-tt-btn-primary" disabled={busy}>
                  Save bell schedule
                </button>
              </div>
            </fieldset>
          </form>
        </section>
      ) : tab === 'timetable' ? (
        <section className="ms-tt-panel" aria-labelledby={`${uid}-grid`}>
          <h2 id={`${uid}-grid`}>Class timesheet</h2>
          <p className="ms-tt-sub">
            Build each class&apos;s week. Periods come from the{' '}
            <button type="button" className="ms-tt-inline-link" onClick={() => setTab('bell')}>
              bell schedule
            </button>
            . Allocate a subject, teacher and room to each lesson. Clash checks refuse the same
            teacher or room in two classes at the same period.
          </p>

          <div className="ms-tt-card ms-tt-filters">
            <label className="ms-label" htmlFor={`${uid}-year`}>
              Academic year
            </label>
            <label className="ms-label" htmlFor={`${uid}-term`}>
              Term
            </label>
            <label className="ms-label" htmlFor={`${uid}-class`}>
              Class
            </label>
            <SelectMenu id={`${uid}-year`} className="ms-input" value={yearId} disabled={busy} onChange={(v) => {
                const next = v;
                setYearId(next);
                const nextTerms = terms.filter((t) => t.academicYearId === next);
                setTermId(nextTerms.find((t) => t.isCurrent)?.id ?? nextTerms[0]?.id ?? '');
                const nextClasses = classes.filter((c) => c.academicYearId === next);
                setClassId(nextClasses[0]?.id ?? '');
              }} options={[...years.map((y) => ({ value: String(y.id), label: `${y.name} ${y.isCurrent ? ' (current)' : '' }` }))]} />
            <SelectMenu id={`${uid}-term`} className="ms-input" value={termId} disabled={busy || yearTerms.length === 0} onChange={setTermId} options={[...(yearTerms.length === 0 ? [{ value: "", label: "No terms" }] : []), ...yearTerms.map((t) => ({ value: String(t.id), label: `${t.name} ${t.isCurrent ? ' (current)' : '' }` }))]} />
            <SelectMenu id={`${uid}-class`} className="ms-input" value={classId} disabled={busy || yearClasses.length === 0} onChange={setClassId} options={[...(yearClasses.length === 0 ? [{ value: "", label: "No classes" }] : []), ...yearClasses.map((c) => ({ value: String(c.id), label: c.name }))]} />
            <button
              type="button"
              className="ms-tt-btn-apply"
              disabled={busy || !yearId || !classId}
              onClick={() => void loadTimetable()}
            >
              Load
            </button>
          </div>

          {bellSaved.periods.length === 0 ? (
            <div className="ms-tt-empty">
              Set and save a bell schedule before creating a class timesheet.
              <button type="button" className="ms-tt-btn-primary" onClick={() => setTab('bell')}>
                Open bell schedule
              </button>
            </div>
          ) : bundle ? (
            <>
              <div className="ms-tt-card ms-tt-scope">
                <p className="ms-tt-scope-label">
                  {selectedClass?.name ?? 'Class'}
                  {selectedTerm ? ` in ${selectedTerm.name}` : ''}:
                </p>
                <div className="ms-tt-scope-toggle" role="group" aria-label="Timesheet scope">
                  <button
                    type="button"
                    className={`ms-tt-scope-btn${viewScope === 'year' ? ' ms-tt-scope-on' : ''}`}
                    onClick={() => setViewScope('year')}
                  >
                    Whole year
                  </button>
                  <button
                    type="button"
                    className={`ms-tt-scope-btn${viewScope === 'term' ? ' ms-tt-scope-on' : ''}`}
                    onClick={() => setViewScope('term')}
                    disabled={!termId}
                  >
                    This term only
                  </button>
                </div>
                <p className="ms-tt-scope-status">
                  {viewScope === 'term'
                    ? bundle.term
                      ? 'A separate term timesheet applies.'
                      : bundle.wholeYear
                        ? 'No term timesheet yet — whole-year applies if present.'
                        : 'No timesheet yet.'
                    : bundle.wholeYear
                      ? 'The whole-year timesheet applies.'
                      : 'No whole-year timesheet yet.'}
                </p>

                {viewScope === 'year' && !bundle.wholeYear ? (
                  <div className="ms-tt-create-actions">
                    <button
                      type="button"
                      className="ms-tt-btn-primary"
                      disabled={busy}
                      onClick={() => void createTimetable('empty', false)}
                    >
                      Create whole-year timesheet
                    </button>
                  </div>
                ) : null}

                {viewScope === 'term' && !bundle.term ? (
                  <div className="ms-tt-create-actions">
                    <button
                      type="button"
                      className="ms-tt-btn-primary"
                      disabled={busy || !bundle.wholeYear}
                      onClick={() => void createTimetable('copy_year', true)}
                    >
                      Separate {selectedTerm?.name ?? 'term'} timesheet, starting from the whole
                      year
                    </button>
                    <button
                      type="button"
                      className="ms-tt-btn-ghost"
                      disabled={busy}
                      onClick={() => void createTimetable('empty', true)}
                    >
                      …starting empty
                    </button>
                    {!bundle.wholeYear ? (
                      <button
                        type="button"
                        className="ms-tt-btn-primary"
                        disabled={busy}
                        onClick={() => void createTimetable('empty', true)}
                      >
                        Create for {selectedTerm?.name ?? 'term'} only
                      </button>
                    ) : null}
                  </div>
                ) : null}

                {viewScope === 'year' && bundle.wholeYear ? (
                  <button
                    type="button"
                    className="ms-tt-btn-danger"
                    disabled={busy}
                    onClick={() => void removeTimetable(bundle.wholeYear!.id)}
                  >
                    Delete whole-year timesheet
                  </button>
                ) : null}
                {viewScope === 'term' && bundle.term ? (
                  <button
                    type="button"
                    className="ms-tt-btn-danger"
                    disabled={busy}
                    onClick={() => void removeTimetable(bundle.term!.id)}
                  >
                    Delete the {selectedTerm?.name ?? 'term'} timesheet
                  </button>
                ) : null}
              </div>

              {displayedTt ? (
                <>
                  <p className="ms-tt-publish-note">
                    {displayedTt.status === 'published'
                      ? 'Published — families see this week on the child timetable.'
                      : 'Draft — families cannot see this timesheet until you publish it.'}
                    {viewScope === 'term' && selectedTerm ? ` (${selectedTerm.name})` : ''}.
                  </p>
                  <div className="ms-tt-period-foot">
                    {displayedTt.status === 'published' ? (
                      <button
                        type="button"
                        className="ms-tt-btn-ghost"
                        disabled={busy}
                        onClick={() => void publishTimetable(displayedTt.id, false)}
                      >
                        Unpublish
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="ms-tt-btn-primary"
                        disabled={busy}
                        onClick={() => void publishTimetable(displayedTt.id, true)}
                      >
                        Publish to family portal
                      </button>
                    )}
                  </div>
                  <div className="ms-tt-grid-wrap">
                    <table className="ms-tt-grid">
                      <thead>
                        <tr>
                          <th scope="col">Period</th>
                          {gridDays.map((d) => (
                            <th key={d} scope="col">
                              {DAY_LABELS.find((x) => x.day === d)?.label ?? `Day ${d}`}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {gridPeriods.map((p) => {
                          const isBlock = p.kind !== 'lesson';
                          if (isBlock) {
                            return (
                              <tr key={p.id}>
                                <th scope="row">
                                  <strong>{p.name}</strong>
                                  <span className="ms-tt-time">
                                    {p.startsAt}–{p.endsAt}
                                  </span>
                                </th>
                                <td colSpan={Math.max(gridDays.length, 1)} className="ms-tt-block">
                                  {p.name.toUpperCase()}
                                </td>
                              </tr>
                            );
                          }
                          return (
                            <tr key={p.id}>
                              <th scope="row">
                                <strong>{p.name}</strong>
                                <span className="ms-tt-time">
                                  {p.startsAt}–{p.endsAt}
                                </span>
                              </th>
                              {gridDays.map((d) => {
                                const label = slotLabel(displayedTt, p.id, d);
                                return (
                                  <td key={`${p.id}-${d}`}>
                                    <button
                                      type="button"
                                      className={`ms-tt-cell${label ? ' ms-tt-cell-filled' : ''}`}
                                      disabled={busy}
                                      onClick={() => {
                                        const existing = findSlot(displayedTt, p.id, d);
                                        setSlotEdit({
                                          timetableId: displayedTt.id,
                                          bellPeriodId: p.id,
                                          weekday: d,
                                          label: existing?.activityLabel ?? '',
                                          subjectId: existing?.subjectId ?? '',
                                          staffProfileId: existing?.staffProfileId ?? '',
                                          roomId: existing?.roomId ?? '',
                                        });
                                      }}
                                    >
                                      {label || '+'}
                                    </button>
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <div className="ms-tt-empty">
                  {selectedClass?.name ?? 'Class'} has no timesheet
                  {viewScope === 'term' && selectedTerm ? ` for ${selectedTerm.name}` : ''} yet
                  {selectedYear ? ` (${selectedYear.name})` : ''}.
                </div>
              )}
            </>
          ) : (
            <div className="ms-tt-empty">Choose year, term and class, then Load.</div>
          )}
        </section>
      ) : tab === 'rooms' ? (
        <section className="ms-tt-panel" aria-labelledby={`${uid}-rooms`}>
          <h2 id={`${uid}-rooms`}>Teaching rooms</h2>
          <p className="ms-tt-sub">
            Rooms used on the class timesheet. This is not hostel accommodation.
          </p>
          <form onSubmit={addRoom} className="ms-tt-stack">
            <div className="ms-tt-period-row">
              <input
                className="ms-input"
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                placeholder="Room name"
                required
                disabled={busy}
                aria-label="Room name"
              />
              <input
                className="ms-input"
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value)}
                placeholder="Code"
                required
                disabled={busy}
                aria-label="Room code"
              />
              <button type="submit" className="ms-tt-btn-primary" disabled={busy}>
                Add room
              </button>
            </div>
          </form>
          {rooms.length === 0 ? (
            <p className="ms-tt-empty">No teaching rooms yet.</p>
          ) : (
            <ul>
              {rooms.map((r) => (
                <li key={r.id}>
                  {r.name} ({r.code})
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <section className="ms-tt-panel ms-tt-sub-panel" aria-labelledby={`${uid}-sub`}>
          <header className="ms-tt-sub-head">
            <div>
              <p className="ms-tt-sub-kicker">Day cover</p>
              <h2 id={`${uid}-sub`}>Cover teachers</h2>
            </div>
            <button
              type="button"
              className="ms-tt-inline-link"
              onClick={() => setTab('timetable')}
            >
              Open class timesheet
            </button>
          </header>

          <p className="ms-tt-sub ms-tt-sub-lede">
            Assign a covering teacher to one lesson on a specific date. The weekly plan stays unchanged;
            families see the cover on the published class week for that date only.
          </p>

          <div className="ms-tt-sub-summary" aria-label="Cover summary">
            <article>
              <span>Active covers</span>
              <strong>{activeCovers}</strong>
            </article>
            <article>
              <span>Recorded</span>
              <strong>{substitutions.length}</strong>
            </article>
            <article>
              <span>Context</span>
              <strong className="ms-tt-sub-context">
                {selectedClass?.name ?? 'No class'}
                {selectedYear ? ` · ${selectedYear.name}` : ''}
              </strong>
            </article>
          </div>

          {!displayedTt ? (
            <p className="ms-tt-sub-prereq" role="status">
              Open the <strong>Class timesheet</strong> tab, choose year, term and class, then{' '}
              <strong>Load</strong> so lesson slots appear here.
            </p>
          ) : null}

          <div className="ms-tt-sub-layout">
            <form onSubmit={(e) => void createSubstitution(e)} className="ms-tt-sub-form-card">
              <h3>Plan cover</h3>
              <p className="ms-tt-sub-form-hint">
                Pick the calendar day, then the lesson period. Optional room and reason are visible to
                staff only.
              </p>
              <div className="ms-tt-sub-form-grid">
                <label className="ms-field" htmlFor={`${uid}-sub-date`}>
                  <span className="ms-label">Lesson date</span>
                  <input
                    id={`${uid}-sub-date`}
                    className="ms-input"
                    type="date"
                    required
                    value={subDate}
                    disabled={busy}
                    onChange={(e) => {
                      setSubDate(e.target.value);
                      setSubSlotId('');
                    }}
                  />
                </label>
                <label className="ms-field" htmlFor={`${uid}-sub-slot`}>
                  <span className="ms-label">Lesson</span>
                  <SelectMenu
                    id={`${uid}-sub-slot`}
                    className="ms-input"
                    required
                    value={subSlotId}
                    disabled={busy || !displayedTt || !subDate}
                    onChange={setSubSlotId}
                    options={[
                      {
                        value: '',
                        label: !subDate
                          ? 'Choose a date first'
                          : !displayedTt
                            ? 'Load a class timesheet first'
                            : 'Select lesson',
                      },
                      ...(displayedTt && subDate
                        ? displayedTt.slots
                            .filter((s) => {
                              const [y, m, d] = subDate.split('-').map(Number);
                              const sun0 = new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
                              const weekday = sun0 === 0 ? 7 : sun0;
                              return s.weekday === weekday;
                            })
                            .map((s) => ({
                              value: String(s.id),
                              label:
                                (gridPeriods.find((p) => p.id === s.bellPeriodId)?.name ?? 'Period') +
                                ' · ' +
                                (s.subjectName || s.activityLabel || 'Lesson') +
                                (s.teacherName ? ` · ${s.teacherName}` : ''),
                            }))
                        : []),
                    ]}
                  />
                </label>
                <label className="ms-field" htmlFor={`${uid}-sub-cover`}>
                  <span className="ms-label">Covering teacher</span>
                  <SelectMenu
                    id={`${uid}-sub-cover`}
                    className="ms-input"
                    required
                    value={subCoverId}
                    disabled={busy}
                    onChange={setSubCoverId}
                    options={[
                      { value: '', label: 'Select teacher' },
                      ...staff.map((s) => ({
                        value: String(s.id),
                        label: `${s.familyName} ${s.givenName}`,
                      })),
                    ]}
                  />
                </label>
                <label className="ms-field" htmlFor={`${uid}-sub-room`}>
                  <span className="ms-label">Cover room (optional)</span>
                  <SelectMenu
                    id={`${uid}-sub-room`}
                    className="ms-input"
                    value={subRoomId}
                    disabled={busy}
                    onChange={setSubRoomId}
                    options={[
                      { value: '', label: 'Keep planned room' },
                      ...rooms
                        .filter((r) => r.active)
                        .map((r) => ({ value: String(r.id), label: `${r.name} (${r.code})` })),
                    ]}
                  />
                </label>
                <label className="ms-field ms-tt-sub-reason" htmlFor={`${uid}-sub-reason`}>
                  <span className="ms-label">Reason (optional)</span>
                  <input
                    id={`${uid}-sub-reason`}
                    className="ms-input"
                    value={subReason}
                    maxLength={500}
                    disabled={busy}
                    placeholder="e.g. planned leave, training"
                    onChange={(e) => setSubReason(e.target.value)}
                  />
                </label>
              </div>
              <div className="ms-tt-sub-actions">
                <button type="submit" className="ms-tt-btn-primary" disabled={busy || !displayedTt}>
                  {busy ? 'Saving…' : 'Save cover'}
                </button>
              </div>
            </form>

            <section className="ms-tt-sub-history" aria-labelledby={`${uid}-sub-history`}>
              <h3 id={`${uid}-sub-history`}>Recorded covers</h3>
              {substitutions.length === 0 ? (
                <div className="ms-tt-sub-empty">
                  <p>No substitutions recorded yet.</p>
                  <p className="ms-tt-sub-empty-hint">Saved covers for this school appear here.</p>
                </div>
              ) : (
                <div className="ms-tt-sub-table-wrap">
                  <table className="ms-tt-grid ms-tt-sub-table">
                    <thead>
                      <tr>
                        <th scope="col">Date</th>
                        <th scope="col">Class</th>
                        <th scope="col">Period</th>
                        <th scope="col">Planned</th>
                        <th scope="col">Cover</th>
                        <th scope="col">Status</th>
                        <th scope="col">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {substitutions.map((row) => (
                        <tr key={row.id}>
                          <td>{row.onDate}</td>
                          <td>{row.className}</td>
                          <td>{row.bellPeriodName}</td>
                          <td>{row.plannedTeacherName ?? '—'}</td>
                          <td>{row.coverTeacherName}</td>
                          <td>
                            <span
                              className="ms-tt-sub-pill"
                              data-status={row.status === 'active' ? 'active' : 'cancelled'}
                            >
                              {row.status === 'active' ? 'Active' : 'Cancelled'}
                            </span>
                          </td>
                          <td>
                            {row.status === 'active' ? (
                              <button
                                type="button"
                                className="ms-tt-btn-ghost"
                                disabled={busy}
                                onClick={() => void cancelSubstitution(row.id)}
                              >
                                Cancel
                              </button>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </section>
      )}

      {slotEdit ? (
        <div className="ms-tt-modal-root" role="presentation">
          <button
            type="button"
            className="ms-tt-modal-backdrop"
            aria-label="Close"
            onClick={() => setSlotEdit(null)}
          />
          <div
            className="ms-tt-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${uid}-slot`}
          >
            <h3 id={`${uid}-slot`}>Lesson allocation</h3>
            <p className="ms-tt-sub">
              Subject, teacher and room for this period. Clash checks apply.
            </p>
            <label className="ms-label">
              Subject
              <SelectMenu className="ms-input" value={slotEdit.subjectId} onChange={(v) => setSlotEdit({ ...slotEdit, subjectId: v })} options={[{ value: "", label: "None" }, ...subjects
                  .filter((s) => s.active).map((s) => ({ value: String(s.id), label: `${s.code} ${s.name }` }))]} />
            </label>
            <label className="ms-label">
              Teacher
              <SelectMenu className="ms-input" value={slotEdit.staffProfileId} onChange={(v) => setSlotEdit({ ...slotEdit, staffProfileId: v })} options={[{ value: "", label: "None" }, ...staff.map((s) => ({ value: String(s.id), label: `${s.familyName} ${s.givenName }` }))]} />
            </label>
            <label className="ms-label">
              Room
              <SelectMenu className="ms-input" value={slotEdit.roomId} onChange={(v) => setSlotEdit({ ...slotEdit, roomId: v })} options={[{ value: "", label: "None" }, ...rooms
                  .filter((r) => r.active).map((r) => ({ value: String(r.id), label: `${r.name} (${r.code})` }))]} />
            </label>
            <input
              className="ms-input"
              value={slotEdit.label}
              onChange={(e) => setSlotEdit({ ...slotEdit, label: e.target.value })}
              placeholder="Optional label (e.g. Games)"
              maxLength={120}
            />
            <div className="ms-tt-period-foot">
              <button type="button" className="ms-tt-btn-ghost" onClick={() => setSlotEdit(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="ms-tt-btn-primary"
                disabled={busy}
                onClick={() => void saveSlot()}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
