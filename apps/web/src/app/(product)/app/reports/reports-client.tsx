'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Tab = 'recording' | 'academic' | 'attendance' | 'enrolment';
type Term = { id: string; academicYearId: string; name: string; startsOn: string; endsOn: string };

function formatRange(startsOn: string, endsOn: string): string {
  const fmt = (iso: string) => {
    const [y, m, d] = iso.slice(0, 10).split('-');
    const dt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    return dt.toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
  };
  return `${fmt(startsOn)} – ${fmt(endsOn)}`;
}

async function downloadExport(termId: string, tab: Tab, format: 'csv' | 'excel' | 'pdf') {
  const res = await fetch(
    `/api/v1/performance/export?academicTermId=${encodeURIComponent(termId)}&tab=${tab}&format=${format}`,
    { method: 'GET', credentials: 'include' },
  );
  if (!res.ok) throw new Error('Export failed');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const disposition = res.headers.get('content-disposition') ?? '';
  const match = /filename="([^"]+)"/i.exec(disposition);
  a.href = url;
  a.download = match?.[1] ?? `myskolos-${tab}.${format === 'excel' ? 'xls' : format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function ExportMenu({
  termId,
  tab,
  onError,
}: {
  termId: string;
  tab: Tab;
  onError: (msg: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="ms-perf-export">
      <button type="button" className="ms-led-secondary" onClick={() => setOpen((v) => !v)}>
        Export
      </button>
      {open ? (
        <ul className="ms-led-suggest">
          {(
            [
              ['csv', 'CSV'],
              ['excel', 'Excel (whole report)'],
              ['pdf', 'PDF (whole report)'],
            ] as const
          ).map(([format, label]) => (
            <li key={format}>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  void downloadExport(termId, tab, format).catch(() => onError('Export failed'));
                }}
              >
                {label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function ReportsPerformanceClient({
  admin,
  currentTermId,
  attendanceLinePercent: initialLine,
  subjectPeriodAttendance: initialSubjectPeriod,
  years,
  terms,
}: {
  admin: boolean;
  currentTermId: string;
  attendanceLinePercent: number;
  subjectPeriodAttendance: boolean;
  years: Array<{ id: string; name: string }>;
  terms: Term[];
}) {
  const [tab, setTab] = useState<Tab>('recording');
  const [termId, setTermId] = useState(currentTermId || terms[0]?.id || '');
  const [recordView, setRecordView] = useState<'school' | 'teachers'>('school');
  const [recordCategory, setRecordCategory] = useState<'all' | 'registers' | 'scores' | 'report_cards'>(
    'all',
  );
  const [line, setLine] = useState(initialLine);
  const [subjectPeriod, setSubjectPeriod] = useState(initialSubjectPeriod);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState<Record<string, unknown> | null>(null);
  const [academic, setAcademic] = useState<Record<string, unknown> | null>(null);
  const [attendance, setAttendance] = useState<Record<string, unknown> | null>(null);
  const [enrolment, setEnrolment] = useState<Record<string, unknown> | null>(null);

  const term = terms.find((t) => t.id === termId) ?? terms[0];
  const yearName = years.find((y) => y.id === term?.academicYearId)?.name ?? '';

  const tabs: Array<{ id: Tab; label: string; purpose: string }> = [
    {
      id: 'recording',
      label: 'Recording',
      purpose:
        'Are registers, scores and report cards getting in this term — and where aren’t they? This page counts records, not results.',
    },
    {
      id: 'academic',
      label: 'Academic',
      purpose: 'Averages from issued report cards only. A class appears here once its report cards are issued.',
    },
    {
      id: 'attendance',
      label: 'Attendance',
      purpose:
        'Present or late, out of the days each student was marked. Excused counts as marked but not attended.',
    },
    {
      id: 'enrolment',
      label: 'Enrollments',
      purpose: 'Students on roll by level, compared with the term before, and who joined or left.',
    },
  ];
  const active = tabs.find((t) => t.id === tab) ?? tabs[0]!;

  useEffect(() => {
    if (!termId) return;
    let cancelled = false;
    setBusy(true);
    setError(null);
    void (async () => {
      try {
        const path =
          tab === 'recording'
            ? `/performance/recording?academicTermId=${encodeURIComponent(termId)}&view=${recordView}&category=${recordCategory}`
            : `/performance/${tab}?academicTermId=${encodeURIComponent(termId)}`;
        const res = await browserApi(path, { method: 'GET', csrf: false });
        if (cancelled) return;
        if (!res.ok) {
          if (tab === 'recording') setRecording(null);
          if (tab === 'academic') setAcademic(null);
          if (tab === 'attendance') setAttendance(null);
          if (tab === 'enrolment') setEnrolment(null);
          setError('Unable to load this report');
          return;
        }
        const data = (await res.json()) as { snapshot?: Record<string, unknown> };
        if (tab === 'recording') setRecording(data.snapshot ?? null);
        if (tab === 'academic') setAcademic(data.snapshot ?? null);
        if (tab === 'attendance') setAttendance(data.snapshot ?? null);
        if (tab === 'enrolment') setEnrolment(data.snapshot ?? null);
      } catch {
        if (cancelled) return;
        setError('Unable to load this report');
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tab, termId, recordView, recordCategory, reloadKey]);

  const matchingTerms = useMemo(
    () => (term ? terms.filter((t) => t.academicYearId === term.academicYearId) : terms),
    [term, terms],
  );

  return (
    <div className="ms-mod ms-led ms-perf" data-hydrated="true">
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="ms-perf-pills" role="tablist" aria-label="Reports and Performance">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            className="ms-perf-pill"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <header className="ms-hub-head">
        <h2 className="ms-fin-title">{active.id === 'recording' ? 'Recording completeness' : `${active.label}${active.id === 'academic' ? ' results' : ''}`}</h2>
        <p className="ms-hub-head-purpose">{active.purpose}</p>
        {term ? (
          <p className="ms-led-meta">
            {term.name}
            {yearName ? ` (${yearName})` : ''} · {formatRange(term.startsOn, term.endsOn)}
            {tab === 'recording' && recording && typeof recording.term === 'object' && recording.term
              ? ` · counted up to school days shown below`
              : ''}
          </p>
        ) : (
          <p className="ms-led-meta">No academic term is set up yet.</p>
        )}
      </header>
      <div className="ms-fin-filters">
        <label>
          Year
          <select
            className="ms-input"
            value={term?.academicYearId ?? ''}
            onChange={(e) => {
              const yearTerms = terms.filter((t) => t.academicYearId === e.target.value);
              const next = yearTerms.find((t) => t.id === currentTermId) ?? yearTerms[0];
              if (next) setTermId(next.id);
            }}
          >
            {years.map((y) => (
              <option key={y.id} value={y.id}>
                {y.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Term
          <select className="ms-input" value={termId} onChange={(e) => setTermId(e.target.value)}>
            {matchingTerms.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {busy && !recording && !academic && !attendance && !enrolment ? <p>Loading…</p> : null}

      {tab === 'recording' && recording ? (
        <RecordingView
          admin={admin}
          view={recordView}
          onView={setRecordView}
          category={recordCategory}
          onCategory={setRecordCategory}
          snapshot={recording}
          termId={termId}
          onError={setError}
        />
      ) : null}
      {tab === 'academic' && academic ? (
        <AcademicView snapshot={academic} termId={termId} onError={setError} />
      ) : null}
      {tab === 'attendance' && attendance ? (
        <AttendanceView
          admin={admin}
          line={line}
          snapshot={attendance}
          termId={termId}
          onChangeLine={() => admin && setSettingsOpen(true)}
          onError={setError}
        />
      ) : null}
      {tab === 'enrolment' && enrolment ? (
        <EnrolmentView snapshot={enrolment} termId={termId} onError={setError} />
      ) : null}
      {settingsOpen && admin ? (
        <AttendanceSettingsModal
          line={line}
          subjectPeriod={subjectPeriod}
          busy={busy}
          onClose={() => setSettingsOpen(false)}
          onSaved={(next) => {
            if (next.attendanceLinePercent != null) {
              setLine(next.attendanceLinePercent);
              setReloadKey((n) => n + 1);
            }
            if (next.subjectPeriodAttendance != null) {
              setSubjectPeriod(next.subjectPeriodAttendance);
            }
          }}
          onError={setError}
        />
      ) : null}
    </div>
  );
}

function AttendanceSettingsModal({
  line,
  subjectPeriod,
  busy,
  onClose,
  onSaved,
  onError,
}: {
  line: number;
  subjectPeriod: boolean;
  busy: boolean;
  onClose: () => void;
  onSaved: (next: { attendanceLinePercent?: number; subjectPeriodAttendance?: boolean }) => void;
  onError: (msg: string) => void;
}) {
  const [enabled, setEnabled] = useState(subjectPeriod);
  const [percent, setPercent] = useState(String(line));
  const [savingPeriod, setSavingPeriod] = useState(false);
  const [savingLine, setSavingLine] = useState(false);

  async function savePeriod(e: FormEvent) {
    e.preventDefault();
    setSavingPeriod(true);
    const res = await browserApi('/performance/settings', {
      method: 'PATCH',
      body: JSON.stringify({ subjectPeriodAttendance: enabled }),
    });
    setSavingPeriod(false);
    if (!res.ok) {
      onError('Could not save subject-period attendance');
      return;
    }
    const data = (await res.json()) as { subjectPeriodAttendance: boolean };
    onSaved({ subjectPeriodAttendance: data.subjectPeriodAttendance });
  }

  async function saveLine(e: FormEvent) {
    e.preventDefault();
    const next = Number(percent);
    if (!Number.isInteger(next) || next < 50 || next > 100) {
      onError('List students below must be a whole number from 50 to 100.');
      return;
    }
    setSavingLine(true);
    const res = await browserApi('/performance/settings', {
      method: 'PATCH',
      body: JSON.stringify({ attendanceLinePercent: next }),
    });
    setSavingLine(false);
    if (!res.ok) {
      onError('Could not change the attendance line');
      return;
    }
    const data = (await res.json()) as { attendanceLinePercent: number };
    onSaved({ attendanceLinePercent: data.attendanceLinePercent });
  }

  return (
    <div className="ms-led-modal-root" role="presentation">
      <button type="button" className="ms-led-modal-backdrop" aria-label="Close" onClick={onClose} />
      <div
        className="ms-led-modal ms-perf-settings-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="perf-att-settings-title"
      >
        <header className="ms-led-modal-head">
          <h2 id="perf-att-settings-title">Subject-period attendance</h2>
          <button type="button" className="ms-led-modal-close" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="ms-led-modal-body">
          <p className="ms-led-meta">
            Enable to let subject teachers mark per-period attendance for their assigned subjects, in
            addition to the universal daily register. Disabling hides the feature from teachers; any
            marks already recorded are kept.
          </p>
          <form onSubmit={(e) => void savePeriod(e)}>
            <label className="ms-perf-switch-row">
              <span>
                <strong>Subject-period attendance</strong>
                <small>{enabled ? 'Enabled' : 'Disabled'}</small>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                className={`ms-perf-switch${enabled ? ' is-on' : ''}`}
                onClick={() => setEnabled((v) => !v)}
                disabled={savingPeriod || busy}
              >
                <span className="ms-perf-switch-knob" />
              </button>
            </label>
            <button className="ms-led-primary" type="submit" disabled={savingPeriod || busy}>
              {savingPeriod ? 'Saving…' : 'Save'}
            </button>
          </form>
          <hr className="ms-perf-settings-rule" />
          <form onSubmit={(e) => void saveLine(e)}>
            <h3 className="ms-perf-settings-sub">Often absent</h3>
            <p className="ms-led-meta">
              The Attendance report lists every student whose attendance this term is below this
              line, so you can follow up with their family. Most schools use 90%.
            </p>
            <label>
              List students below (%)
              <input
                className="ms-input"
                inputMode="numeric"
                value={percent}
                onChange={(e) => setPercent(e.target.value)}
                disabled={savingLine || busy}
              />
            </label>
            <p className="ms-led-meta">A whole number from 50 to 100.</p>
            <button className="ms-led-primary" type="submit" disabled={savingLine || busy}>
              {savingLine ? 'Saving…' : 'Save'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

function RecordingView({
  admin,
  view,
  onView,
  category,
  onCategory,
  snapshot,
  termId,
  onError,
}: {
  admin: boolean;
  view: 'school' | 'teachers';
  onView: (v: 'school' | 'teachers') => void;
  category: 'all' | 'registers' | 'scores' | 'report_cards';
  onCategory: (v: 'all' | 'registers' | 'scores' | 'report_cards') => void;
  snapshot: Record<string, unknown>;
  termId: string;
  onError: (msg: string) => void;
}) {
  const needs = (snapshot.needsAttention as Array<{ title: string; classes: string[]; href: string }>) ?? [];
  const registers = (snapshot.registers as Array<{
    classId?: string;
    className: string;
    students: number;
    registersTaken: number;
    schoolDays: number;
    lastRegister: string | null;
  }>) ?? [];
  const scores = snapshot.scores as {
    entered: number;
    expected: number;
    missing?: number;
    notes: string[];
  } | undefined;
  const cards = (snapshot.reportCards as Array<{ className: string; draft: number; issued: number; noCard: number }>) ?? [];
  const teachers = (snapshot.teachers as Array<{ name: string; registersKeyed: number; scoresKeyed: number }>) ?? [];
  const teacherRoleCount = Number(snapshot.teacherRoleCount ?? 0);
  const term = snapshot.term as { schoolDayCount?: number } | undefined;
  const definitions = (snapshot.metricDefinitions as Array<{
    id: string;
    title: string;
    completeWhen: string;
    incompleteWhen: string;
    notes: string;
  }>) ?? [];
  const missingRegisters = (snapshot.missingRegisters as Array<{
    className: string;
    days: number;
    dates: string[];
    href: string;
  }>) ?? [];
  const incompleteScores = (snapshot.incompleteScores as Array<{
    assessmentId: string;
    title: string;
    className: string;
    subjectName: string;
    missingCount: number;
    missingStudents: Array<{ name: string; admissionNumber: string }>;
    href: string;
  }>) ?? [];
  const incompleteCards = (snapshot.incompleteReportCards as Array<{
    studentId: string;
    className: string;
    name: string;
    admissionNumber: string;
    missing: string;
    href: string;
  }>) ?? [];
  const showRegisters = category === 'all' || category === 'registers';
  const showScores = category === 'all' || category === 'scores';
  const showCards = category === 'all' || category === 'report_cards';

  return (
    <>
      <section className="ms-led-board">
        <div className="ms-led-board-head">
          <div>
            <h2>How completeness is counted</h2>
            <p className="ms-led-meta">
              Policy {String(snapshot.policyId ?? 'myskolos.recording-completeness.v1')}. These rules
              come from existing school records — they are not a statutory return.{' '}
              {admin ? 'You can see every class in this school.' : 'You only see classes you are assigned to.'}
            </p>
          </div>
        </div>
        <ul className="ms-perf-alerts">
          {definitions.map((item) => (
            <li key={item.id}>
              <div>
                <strong>{item.title}</strong>
                <p>
                  Complete: {item.completeWhen} Incomplete: {item.incompleteWhen} {item.notes}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {needs.length > 0 ? (
        <section className="ms-led-board">
          <div className="ms-led-board-head">
            <h2>Needs attention</h2>
          </div>
          <ul className="ms-perf-alerts">
            {needs.map((item) => (
              <li key={item.title}>
                <div>
                  <strong>{item.title}</strong>
                  <p>{item.classes.join(', ')}</p>
                </div>
                <Link
                  className="ms-pay-run-link"
                  href={item.href.startsWith('/app/') ? item.href : '/app/assignments'}
                >
                  Open assignments
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="ms-perf-pills" role="tablist" aria-label="Recording category">
        {(
          [
            ['all', 'All gaps'],
            ['registers', 'Registers'],
            ['scores', 'Scores'],
            ['report_cards', 'Report cards'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            className="ms-perf-pill"
            aria-selected={category === id}
            onClick={() => onCategory(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="ms-perf-pills" role="tablist" aria-label="Recording view">
        <button
          type="button"
          role="tab"
          className="ms-perf-pill"
          aria-selected={view === 'school'}
          onClick={() => onView('school')}
        >
          Whole school
        </button>
        <button
          type="button"
          role="tab"
          className="ms-perf-pill"
          aria-selected={view === 'teachers'}
          onClick={() => onView('teachers')}
        >
          Teacher recording activity
        </button>
      </div>

      {view === 'teachers' ? (
        <section className="ms-led-board">
          <p className="ms-led-meta">
            Recording activity only — what has been entered, not how students performed or how well
            anyone teaches. Registers are counted against the class, whoever marked them; “keyed
            themselves” shows what this teacher entered personally, since admins sometimes enter
            records for teachers.
          </p>
          {teacherRoleCount === 0 ? (
            <p>No staff hold the teacher role yet.</p>
          ) : teachers.length === 0 ? (
            <p>No teacher recording activity is in scope for this account.</p>
          ) : (
            <div className="ms-plat-table-wrap">
              <table className="ms-plat-table">
                <thead>
                  <tr>
                    <th>Teacher</th>
                    <th>Registers keyed</th>
                    <th>Scores keyed</th>
                  </tr>
                </thead>
                <tbody>
                  {teachers.map((t) => (
                    <tr key={t.name}>
                      <td>{t.name}</td>
                      <td>{t.registersKeyed}</td>
                      <td>{t.scoresKeyed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <>
          {showRegisters ? (
          <section className="ms-led-board">
            <div className="ms-led-board-head">
              <div>
                <h2>Daily registers</h2>
                <p className="ms-led-meta">
                  {String(snapshot.registersTaken ?? 0)} of {String(snapshot.registerExpected ?? 0)} class
                  registers taken
                  {snapshot.missingRegisterDays != null
                    ? ` · ${String(snapshot.missingRegisterDays)} missing`
                    : ''}
                  . A register counts once per class per weekday, whoever marks it.
                  {term?.schoolDayCount != null ? ` ${term.schoolDayCount} school days so far this term (weekdays).` : ''}
                  {snapshot.totalsAgree === false ? ' Totals need a refresh — ask support if this stays.' : ''}
                </p>
              </div>
              <ExportMenu termId={termId} tab="recording" onError={onError} />
            </div>
            {registers.length === 0 ? (
              <p>No classes are in scope for this account this term.</p>
            ) : (
            <div className="ms-plat-table-wrap">
              <table className="ms-plat-table">
                <thead>
                  <tr>
                    <th>Class</th>
                    <th>Students</th>
                    <th>Registers taken</th>
                    <th>Last register</th>
                  </tr>
                </thead>
                <tbody>
                  {registers.map((r) => (
                    <tr key={r.classId ?? r.className}>
                      <td>{r.className}</td>
                      <td>{r.students}</td>
                      <td>
                        {r.registersTaken} of {r.schoolDays} school days
                      </td>
                      <td>{r.lastRegister ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            )}
          </section>
          ) : null}
          {showRegisters ? (
          <section className="ms-led-board">
            <div className="ms-led-board-head">
              <div>
                <h2>Missing registers</h2>
                <p className="ms-led-meta">
                  Weekdays so far this term with no class register. Open the attendance page to mark
                  the class — this report does not change records.
                </p>
              </div>
            </div>
            {missingRegisters.length === 0 ? (
              <p>Every class in scope has a register on each weekday so far.</p>
            ) : (
              <div className="ms-plat-table-wrap">
                <table className="ms-plat-table">
                  <thead>
                    <tr>
                      <th>Class</th>
                      <th>Days missing</th>
                      <th>Dates</th>
                      <th>Open</th>
                    </tr>
                  </thead>
                  <tbody>
                    {missingRegisters.map((m) => (
                      <tr key={m.className}>
                        <td>{m.className}</td>
                        <td>{m.days}</td>
                        <td>{m.dates.slice(0, 8).join(', ')}{m.dates.length > 8 ? '…' : ''}</td>
                        <td>
                          <Link className="ms-pay-run-link" href={m.href}>
                            Open register
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          ) : null}
          {showScores ? (
          <section className="ms-led-board">
            <div className="ms-led-board-head">
              <div>
                <h2>Score entry</h2>
                <p className="ms-led-meta">
                  {scores?.entered ?? 0} of {scores?.expected ?? 0} scores entered
                  {scores?.missing != null ? ` · ${scores.missing} missing` : ''}. Expected = enrolled
                  students × assessments, for each subject a teacher is assigned to in that class.
                </p>
              </div>
            </div>
            {scores?.expected === 0 ? (
              <p className="ms-led-meta">
                No subject teachers are assigned to classes with students this term.
              </p>
            ) : null}
            {scores?.notes?.length ? (
              <p className="ms-led-meta">
                Scores entered for subjects with no teacher assigned in that class (not counted above):{' '}
                {scores.notes.join('; ')}.
              </p>
            ) : null}
            {incompleteScores.length === 0 && (scores?.expected ?? 0) > 0 ? (
              <p>Every expected score in scope has been entered.</p>
            ) : null}
            {incompleteScores.length > 0 ? (
              <div className="ms-plat-table-wrap">
                <table className="ms-plat-table">
                  <thead>
                    <tr>
                      <th>Assessment</th>
                      <th>Class</th>
                      <th>Missing</th>
                      <th>Students without a score</th>
                      <th>Open</th>
                    </tr>
                  </thead>
                  <tbody>
                    {incompleteScores.map((row) => (
                      <tr key={row.assessmentId}>
                        <td>
                          {row.subjectName} · {row.title}
                        </td>
                        <td>{row.className}</td>
                        <td>{row.missingCount}</td>
                        <td>
                          {row.missingStudents
                            .map((s) => `${s.name} (${s.admissionNumber})`)
                            .join('; ')}
                        </td>
                        <td>
                          <Link className="ms-pay-run-link" href={row.href}>
                            Open scores
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            {snapshot.incompleteScoresTruncated ? (
              <p className="ms-led-meta">More missing scores exist than this list can show.</p>
            ) : null}
          </section>
          ) : null}
          {showCards ? (
          <section className="ms-led-board">
            <div className="ms-led-board-head">
              <h2>Report cards</h2>
            </div>
            <p className="ms-led-meta">
              Recording treats a draft or issued card as present. Academic averages use issued cards
              only. Families are not shown draft cards here.
            </p>
            {cards.length === 0 ? (
              <p>No classes are in scope for report cards this term.</p>
            ) : (
            <div className="ms-plat-table-wrap">
              <table className="ms-plat-table">
                <thead>
                  <tr>
                    <th>Class</th>
                    <th>Draft</th>
                    <th>Issued</th>
                    <th>No card</th>
                  </tr>
                </thead>
                <tbody>
                  {cards.map((c) => (
                    <tr key={c.className}>
                      <td>{c.className}</td>
                      <td>{c.draft}</td>
                      <td>{c.issued}</td>
                      <td>{c.noCard}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            )}
            {incompleteCards.length === 0 ? (
              <p className="ms-led-meta">Every enrolled student in scope has a report card for this term.</p>
            ) : (
              <div className="ms-plat-table-wrap">
                <table className="ms-plat-table">
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Admission</th>
                      <th>Class</th>
                      <th>Missing</th>
                      <th>Open</th>
                    </tr>
                  </thead>
                  <tbody>
                    {incompleteCards.map((row) => (
                      <tr key={row.studentId}>
                        <td>{row.name}</td>
                        <td>{row.admissionNumber}</td>
                        <td>{row.className}</td>
                        <td>{row.missing}</td>
                        <td>
                          <Link className="ms-pay-run-link" href={row.href}>
                            Open report cards
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          ) : null}
        </>
      )}
    </>
  );
}

function AcademicView({
  snapshot,
  termId,
  onError,
}: {
  snapshot: Record<string, unknown>;
  termId: string;
  onError: (msg: string) => void;
}) {
  const classes = (snapshot.classes as Array<{ className: string; issued: number; averagePercent: number | null }>) ?? [];
  return (
    <section className="ms-led-board">
      <div className="ms-led-board-head">
        <h2>Class averages</h2>
        <ExportMenu termId={termId} tab="academic" onError={onError} />
      </div>
      <p className="ms-led-meta">
        Released only: issued report cards. Draft cards and unpublished result snapshots are not
        included.
      </p>
      {classes.length === 0 ? (
        <p>No report cards have been issued for this term yet.</p>
      ) : (
        <div className="ms-plat-table-wrap">
          <table className="ms-plat-table">
            <thead>
              <tr>
                <th>Class</th>
                <th>Issued cards</th>
                <th>Average %</th>
              </tr>
            </thead>
            <tbody>
              {classes.map((c) => (
                <tr key={c.className}>
                  <td>{c.className}</td>
                  <td>{c.issued}</td>
                  <td>{c.averagePercent == null ? '—' : c.averagePercent}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function AttendanceView({
  admin,
  line,
  snapshot,
  termId,
  onChangeLine,
  onError,
}: {
  admin: boolean;
  line: number;
  snapshot: Record<string, unknown>;
  termId: string;
  onChangeLine: () => void;
  onError: (msg: string) => void;
}) {
  const weeks = (snapshot.weeks as string[]) ?? [];
  const grid = (snapshot.weekGrid as Array<{
    className: string;
    weeks: Array<{ monday: string; taken: number; schoolDays: number; belowLine: boolean }>;
  }>) ?? [];
  const absent = (snapshot.oftenAbsent as Array<{
    name: string;
    className: string;
    percent: number;
    attended: number;
    marked: number;
  }>) ?? [];
  const missing = (snapshot.missingRegisters as Array<{ className: string; days: number; dates: string[] }>) ?? [];
  return (
    <>
      <section className="ms-led-board">
        <div className="ms-led-board-head">
          <div>
            <h2>Week by week</h2>
            <p className="ms-led-meta">
              Weeks below the school’s {line}% line are shaded.
            </p>
          </div>
          <ExportMenu termId={termId} tab="attendance" onError={onError} />
        </div>
        <div className="ms-plat-table-wrap ms-perf-week">
          <table className="ms-plat-table">
            <thead>
              <tr>
                <th>Class</th>
                {weeks.map((w) => (
                  <th key={w}>w/c {w.slice(8, 10)} {w.slice(5, 7)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grid.map((row) => (
                <tr key={row.className}>
                  <td>{row.className}</td>
                  {row.weeks.map((cell) => (
                    <td key={cell.monday} className={cell.belowLine ? 'ms-perf-below' : undefined}>
                      {cell.schoolDays === 0 ? '—' : cell.taken}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="ms-led-board">
        <div className="ms-led-board-head">
          <div>
            <h2>Often absent — below {line}%</h2>
            <p className="ms-led-meta">
              Students whose attendance this term is under the school’s line, lowest first.{' '}
              {admin ? (
                <button type="button" className="ms-perf-change-line" onClick={onChangeLine}>
                  Change the line.
                </button>
              ) : null}
            </p>
          </div>
        </div>
        {absent.length === 0 ? (
          <p>No student is below {line}% this term.</p>
        ) : (
          <div className="ms-plat-table-wrap">
            <table className="ms-plat-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Class</th>
                  <th>Attended</th>
                  <th>%</th>
                </tr>
              </thead>
              <tbody>
                {absent.map((s) => (
                  <tr key={`${s.name}-${s.className}`}>
                    <td>{s.name}</td>
                    <td>{s.className}</td>
                    <td>
                      {s.attended} of {s.marked}
                    </td>
                    <td>{s.percent}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="ms-led-board">
        <div className="ms-led-board-head">
          <div>
            <h2>Days with no register</h2>
            <p className="ms-led-meta">
              School days so far this term on which a class’s register was not taken. Weekends are
              not counted. Public holidays are not stored in this school yet, so they still appear
              as school days.
            </p>
          </div>
        </div>
        {missing.length === 0 ? (
          <p>Every class has a register on each weekday so far.</p>
        ) : (
          <div className="ms-plat-table-wrap">
            <table className="ms-plat-table">
              <thead>
                <tr>
                  <th>Class</th>
                  <th>Days</th>
                  <th>Dates</th>
                </tr>
              </thead>
              <tbody>
                {missing.map((m) => (
                  <tr key={m.className}>
                    <td>{m.className}</td>
                    <td>{m.days}</td>
                    <td>
                      {m.dates.slice(0, 8).join(', ')}
                      {m.dates.length > 8 ? `, and ${m.dates.length - 8} more` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function EnrolmentView({
  snapshot,
  termId,
  onError,
}: {
  snapshot: Record<string, unknown>;
  termId: string;
  onError: (msg: string) => void;
}) {
  const levels = (snapshot.levels as Array<{
    level: string;
    thisTerm: number;
    previousTerm: number | null;
    change: number | null;
  }>) ?? [];
  const total = Number(snapshot.total ?? 0);
  const firstTerm = Boolean(snapshot.firstTerm);
  return (
    <section className="ms-led-board">
      <div className="ms-led-board-head">
        <div>
          <h2>Students per level</h2>
        </div>
        <ExportMenu termId={termId} tab="enrolment" onError={onError} />
      </div>
      <div className="ms-plat-table-wrap">
        <table className="ms-plat-table">
          <thead>
            <tr>
              <th>Level</th>
              <th>This term</th>
              {firstTerm ? null : <th>Previous term</th>}
            </tr>
          </thead>
          <tbody>
            {levels.map((l) => (
              <tr key={l.level}>
                <td>{l.level}</td>
                <td>{l.thisTerm}</td>
                {firstTerm ? null : <td>{l.previousTerm ?? 0}</td>}
              </tr>
            ))}
            <tr>
              <td>All levels</td>
              <td>{total}</td>
              {firstTerm ? null : <td>—</td>}
            </tr>
          </tbody>
        </table>
      </div>
      {firstTerm ? (
        <p className="ms-led-meta">This is the school’s first term in MySkolOS, so there is no one to compare with.</p>
      ) : null}
    </section>
  );
}
