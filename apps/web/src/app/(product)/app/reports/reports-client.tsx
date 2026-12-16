'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Alert, SelectMenu } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { ReleasedPerformance } from '../results/released-performance';
import { CustomReportBuilder } from './custom-report-builder';
import { CollapsibleReportSection, PaginatedTable } from './reports-table-kit';
import '../attendance/attendance-board.css';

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
  initialTab = 'recording',
}: {
  admin: boolean;
  currentTermId: string;
  attendanceLinePercent: number;
  subjectPeriodAttendance: boolean;
  years: Array<{ id: string; name: string }>;
  terms: Term[];
  initialTab?: Tab;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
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
          <SelectMenu
            className="ms-input"
            aria-label="Year"
            value={term?.academicYearId ?? ''}
            onChange={(v) => {
              const yearTerms = terms.filter((t) => t.academicYearId === v);
              const next = yearTerms.find((t) => t.id === currentTermId) ?? yearTerms[0];
              if (next) setTermId(next.id);
            }}
            options={[...years.map((y) => ({ value: String(y.id), label: y.name }))]}
          />
        </label>
        <label>
          Term
          <SelectMenu
            className="ms-input"
            aria-label="Term"
            value={termId}
            onChange={setTermId}
            options={[...matchingTerms.map((t) => ({ value: String(t.id), label: t.name }))]}
          />
        </label>
      </div>

      {admin && term ? (
        <CustomReportBuilder academicYearId={term.academicYearId} />
      ) : null}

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
      <CollapsibleReportSection
        title="How completeness is counted"
        defaultOpen={false}
        meta={
          <>
            Policy {String(snapshot.policyId ?? 'myskolos.recording-completeness.v1')}. These rules
            come from existing school records — they are not a statutory return.{' '}
            {admin ? 'You can see every class in this school.' : 'You only see classes you are assigned to.'}
          </>
        }
      >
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
      </CollapsibleReportSection>

      {needs.length > 0 ? (
        <CollapsibleReportSection title="Needs attention" defaultOpen count={needs.length}>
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
        </CollapsibleReportSection>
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
        <CollapsibleReportSection
          title="Teacher recording activity"
          defaultOpen
          count={teachers.length}
          meta="Recording activity only — what has been entered, not how students performed. “Keyed themselves” is what this teacher entered personally."
        >
          {teacherRoleCount === 0 ? (
            <p>No staff hold the teacher role yet.</p>
          ) : teachers.length === 0 ? (
            <p>No teacher recording activity is in scope for this account.</p>
          ) : (
            <PaginatedTable
              label="Teacher recording activity"
              items={teachers}
              rowKey={(t) => t.name}
              columns={
                <tr>
                  <th>Teacher</th>
                  <th>Registers keyed</th>
                  <th>Scores keyed</th>
                </tr>
              }
              renderCells={(t) => (
                <>
                  <td>{t.name}</td>
                  <td>{t.registersKeyed}</td>
                  <td>{t.scoresKeyed}</td>
                </>
              )}
            />
          )}
        </CollapsibleReportSection>
      ) : (
        <>
          {showRegisters ? (
          <CollapsibleReportSection
            title="Daily registers"
            defaultOpen
            count={registers.length}
            actions={<ExportMenu termId={termId} tab="recording" onError={onError} />}
            meta={
              <>
                {String(snapshot.registersTaken ?? 0)} of {String(snapshot.registerExpected ?? 0)} class
                registers taken
                {snapshot.missingRegisterDays != null
                  ? ` · ${String(snapshot.missingRegisterDays)} missing`
                  : ''}
                . A register counts once per class per weekday, whoever marks it.
                {term?.schoolDayCount != null ? ` ${term.schoolDayCount} school days so far this term (weekdays).` : ''}
                {snapshot.totalsAgree === false ? ' Totals need a refresh — ask support if this stays.' : ''}
              </>
            }
          >
            <PaginatedTable
              label="Daily registers"
              items={registers}
              rowKey={(r) => r.classId ?? r.className}
              empty={<p>No classes are in scope for this account this term.</p>}
              columns={
                <tr>
                  <th>Class</th>
                  <th>Students</th>
                  <th>Registers taken</th>
                  <th>Last register</th>
                </tr>
              }
              renderCells={(r) => (
                <>
                  <td>{r.className}</td>
                  <td>{r.students}</td>
                  <td>
                    {r.registersTaken} of {r.schoolDays} school days
                  </td>
                  <td>{r.lastRegister ?? '—'}</td>
                </>
              )}
            />
          </CollapsibleReportSection>
          ) : null}
          {showRegisters ? (
          <CollapsibleReportSection
            title="Missing registers"
            defaultOpen={false}
            count={missingRegisters.length}
            meta="Weekdays so far this term with no class register. Open the attendance page to mark the class — this report does not change records."
          >
            <PaginatedTable
              label="Missing registers"
              items={missingRegisters}
              rowKey={(m) => m.className}
              empty={<p>Every class in scope has a register on each weekday so far.</p>}
              columns={
                <tr>
                  <th>Class</th>
                  <th>Days missing</th>
                  <th>Dates</th>
                  <th>Open</th>
                </tr>
              }
              renderCells={(m) => (
                <>
                  <td>{m.className}</td>
                  <td>{m.days}</td>
                  <td>
                    {m.dates.slice(0, 8).join(', ')}
                    {m.dates.length > 8 ? '…' : ''}
                  </td>
                  <td>
                    <Link className="ms-pay-run-link" href={m.href}>
                      Open register
                    </Link>
                  </td>
                </>
              )}
            />
          </CollapsibleReportSection>
          ) : null}
          {showScores ? (
          <CollapsibleReportSection
            title="Score entry"
            defaultOpen={false}
            count={incompleteScores.length}
            meta={
              <>
                {scores?.entered ?? 0} of {scores?.expected ?? 0} scores entered
                {scores?.missing != null ? ` · ${scores.missing} missing` : ''}. Expected = enrolled
                students × assessments, for each subject a teacher is assigned to in that class.
              </>
            }
          >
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
            <PaginatedTable
              label="Incomplete scores"
              items={incompleteScores}
              rowKey={(row) => row.assessmentId}
              empty={
                (scores?.expected ?? 0) > 0 ? (
                  <p>Every expected score in scope has been entered.</p>
                ) : null
              }
              columns={
                <tr>
                  <th>Assessment</th>
                  <th>Class</th>
                  <th>Missing</th>
                  <th>Students without a score</th>
                  <th>Open</th>
                </tr>
              }
              renderCells={(row) => (
                <>
                  <td>
                    {row.subjectName} · {row.title}
                  </td>
                  <td>{row.className}</td>
                  <td>{row.missingCount}</td>
                  <td>
                    {row.missingStudents.map((s) => `${s.name} (${s.admissionNumber})`).join('; ')}
                  </td>
                  <td>
                    <Link className="ms-pay-run-link" href={row.href}>
                      Open scores
                    </Link>
                  </td>
                </>
              )}
            />
            {snapshot.incompleteScoresTruncated ? (
              <p className="ms-led-meta">More missing scores exist than this list can show.</p>
            ) : null}
          </CollapsibleReportSection>
          ) : null}
          {showCards ? (
          <CollapsibleReportSection
            title="Report cards"
            defaultOpen
            count={cards.length}
            meta="Recording treats a draft or issued card as present. Academic averages use issued cards only."
          >
            <PaginatedTable
              label="Report cards by class"
              items={cards}
              rowKey={(c) => c.className}
              empty={<p>No classes are in scope for report cards this term.</p>}
              columns={
                <tr>
                  <th>Class</th>
                  <th>Draft</th>
                  <th>Issued</th>
                  <th>No card</th>
                </tr>
              }
              renderCells={(c) => (
                <>
                  <td>{c.className}</td>
                  <td>{c.draft}</td>
                  <td>{c.issued}</td>
                  <td>{c.noCard}</td>
                </>
              )}
            />
            <CollapsibleReportSection
              title="Students without a report card"
              defaultOpen={false}
              count={incompleteCards.length}
            >
              <PaginatedTable
                label="Incomplete report cards"
                items={incompleteCards}
                rowKey={(row) => row.studentId}
                empty={
                  <p className="ms-led-meta">Every enrolled student in scope has a report card for this term.</p>
                }
                columns={
                  <tr>
                    <th>Student</th>
                    <th>Admission</th>
                    <th>Class</th>
                    <th>Missing</th>
                    <th>Open</th>
                  </tr>
                }
                renderCells={(row) => (
                  <>
                    <td>{row.name}</td>
                    <td>{row.admissionNumber}</td>
                    <td>{row.className}</td>
                    <td>{row.missing}</td>
                    <td>
                      <Link className="ms-pay-run-link" href={row.href}>
                        Open report cards
                      </Link>
                    </td>
                  </>
                )}
              />
            </CollapsibleReportSection>
          </CollapsibleReportSection>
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
  const subjects =
    (snapshot.subjects as Array<{ subjectName: string; averagePercent: number; cards: number }>) ?? [];
  return (
    <CollapsibleReportSection
      title="Class averages"
      defaultOpen
      count={classes.length}
      actions={<ExportMenu termId={termId} tab="academic" onError={onError} />}
    >
      <ReleasedPerformance classes={classes} subjects={subjects} />
      <PaginatedTable
        label="Class averages"
        items={classes}
        rowKey={(c) => c.className}
        empty={<p>No report cards have been issued for this term yet.</p>}
        columns={
          <tr>
            <th>Class</th>
            <th>Issued cards</th>
            <th>Average %</th>
          </tr>
        }
        renderCells={(c) => (
          <>
            <td>{c.className}</td>
            <td>{c.issued}</td>
            <td>{c.averagePercent == null ? '—' : c.averagePercent}</td>
          </>
        )}
      />
    </CollapsibleReportSection>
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
  const [subTab, setSubTab] = useState<
    'overview' | 'by-class' | 'by-student' | 'trends' | 'by-subject' | 'group' | 'detail'
  >('overview');
  const [groupSummary, setGroupSummary] = useState<
    Array<{ className: string; sessionDate: string; present: number; absent: number; late: number; excused: number }>
  >([]);
  const [detailRows, setDetailRows] = useState<
    Array<{ sessionDate: string; className: string; admissionNumber: string; givenName: string; familyName: string; status: string }>
  >([]);
  const [trendPoints, setTrendPoints] = useState<
    Array<{ period: string; marked: number; attendedPercent: number | null }>
  >([]);
  const [weekdayBars, setWeekdayBars] = useState<
    Array<{ label: string; marked: number; attendedPercent: number | null }>
  >([]);
  const [classCompare, setClassCompare] = useState<
    Array<{ className: string; registerDays: number; attendedPercent: number | null }>
  >([]);
  const [subjectRows, setSubjectRows] = useState<
    Array<{ subjectName: string; className: string; registerDays: number; attendedPercent: number | null }>
  >([]);
  const [subjectNote, setSubjectNote] = useState<string | null>(null);
  const term = snapshot.term as { startsOn?: string; endsOn?: string } | undefined;
  const weeks = (snapshot.weeks as string[]) ?? [];
  const grid = (snapshot.weekGrid as Array<{
    className: string;
    weeks: Array<{ monday: string; taken: number; schoolDays: number; belowLine: boolean }>;
  }>) ?? [];
  const absent = (snapshot.oftenAbsent as Array<{
    name: string;
    className: string;
    percent: number | null;
    attended: number;
    marked: number;
  }>) ?? [];
  const allStudents = (snapshot.studentSummaries as Array<{
    name: string;
    className: string;
    admissionNumber: string;
    percent: number | null;
    attended: number;
    marked: number;
  }>) ?? [];
  const missing = (snapshot.missingRegisters as Array<{ className: string; days: number; dates: string[] }>) ?? [];

  useEffect(() => {
    if (subTab !== 'by-subject' || !term?.startsOn || !term?.endsOn) return;
    let cancelled = false;
    void (async () => {
      const res = await browserApi(
        `/attendance/analytics/by-subject?from=${encodeURIComponent(term.startsOn)}&to=${encodeURIComponent(term.endsOn)}`,
        { method: 'GET', csrf: false },
      );
      const body = (await res.json().catch(() => ({}))) as {
        report?: {
          enabled: boolean;
          rows: Array<{
            subjectName: string;
            className: string;
            registerDays: number;
            attendedPercent: number | null;
          }>;
          note?: string;
        };
        message?: string;
      };
      if (cancelled) return;
      if (!res.ok || !body.report) {
        onError(body.message ?? 'Could not load subject-period attendance.');
        setSubjectRows([]);
        return;
      }
      setSubjectNote(body.report.note ?? null);
      setSubjectRows(body.report.rows ?? []);
    })();
    return () => {
      cancelled = true;
    };
  }, [subTab, term?.startsOn, term?.endsOn, onError]);

  useEffect(() => {
    if (subTab !== 'trends' || !term?.startsOn || !term?.endsOn) return;
    let cancelled = false;
    void (async () => {
      const q = `from=${encodeURIComponent(term.startsOn)}&to=${encodeURIComponent(term.endsOn)}`;
      const [tRes, wRes, cRes] = await Promise.all([
        browserApi(`/attendance/analytics/school-trends?${q}&granularity=week`, { method: 'GET', csrf: false }),
        browserApi(`/attendance/analytics/weekday-profile?${q}`, { method: 'GET', csrf: false }),
        browserApi(`/attendance/analytics/class-comparison?${q}`, { method: 'GET', csrf: false }),
      ]);
      const tBody = (await tRes.json().catch(() => ({}))) as {
        trends?: { points?: Array<{ period: string; marked: number; attendedPercent: number | null }> };
      };
      const wBody = (await wRes.json().catch(() => ({}))) as {
        profile?: {
          weekdays?: Array<{ label: string; marked: number; attendedPercent: number | null }>;
        };
      };
      const cBody = (await cRes.json().catch(() => ({}))) as {
        comparison?: {
          rows?: Array<{ className: string; registerDays: number; attendedPercent: number | null }>;
        };
      };
      if (cancelled) return;
      if (!tRes.ok) {
        onError('Could not load attendance trends.');
        setTrendPoints([]);
      } else {
        setTrendPoints(tBody.trends?.points ?? []);
      }
      setWeekdayBars(wBody.profile?.weekdays ?? []);
      setClassCompare(cBody.comparison?.rows ?? []);
    })();
    return () => {
      cancelled = true;
    };
  }, [subTab, term?.startsOn, term?.endsOn, onError]);

  useEffect(() => {
    if ((subTab !== 'group' && subTab !== 'detail') || !term?.startsOn || !term.endsOn) return;
    const from = term.startsOn;
    const to = term.endsOn;
    let cancelled = false;
    void (async () => {
      const res = await browserApi(
        `/reports/attendance?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&limit=100`,
        { method: 'GET', csrf: false },
      );
      const body = (await res.json().catch(() => ({}))) as {
        report?: {
          summary?: typeof groupSummary;
          rows?: typeof detailRows;
        };
        message?: string;
      };
      if (cancelled) return;
      if (!res.ok) {
        onError(body.message ?? 'Could not load the attendance report.');
        setGroupSummary([]);
        setDetailRows([]);
        return;
      }
      setGroupSummary(body.report?.summary ?? []);
      setDetailRows(body.report?.rows ?? []);
    })();
    return () => {
      cancelled = true;
    };
  }, [subTab, term?.startsOn, term?.endsOn, onError]);

  return (
    <>
      <div className="ms-att-tabs" role="tablist" aria-label="Attendance report views">
        {(
          [
            ['overview', 'Overview'],
            ['by-class', 'By class'],
            ['by-student', 'By student'],
            ['trends', 'Trends'],
            ['by-subject', 'By subject'],
            ['group', 'Group'],
            ['detail', 'Detail'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={subTab === id}
            onClick={() => setSubTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {subTab === 'by-subject' ? (
        <CollapsibleReportSection
          title="Subject-period attendance"
          defaultOpen
          count={subjectRows.length}
          meta={
            subjectNote ??
            'Uses subject-period registers when enabled. Not inferred from the daily class register.'
          }
        >
          <PaginatedTable
            label="Subject-period attendance"
            items={subjectRows}
            rowKey={(r) => `${r.className}-${r.subjectName}`}
            empty={<p>No subject-period marks in this term yet.</p>}
            columns={
              <tr>
                <th>Class</th>
                <th>Subject</th>
                <th>Register days</th>
                <th>Attending %</th>
              </tr>
            }
            renderCells={(r) => (
              <>
                <td>{r.className}</td>
                <td>{r.subjectName}</td>
                <td>{r.registerDays}</td>
                <td>{r.attendedPercent == null ? '—' : `${r.attendedPercent}%`}</td>
              </>
            )}
          />
        </CollapsibleReportSection>
      ) : null}
      {subTab !== 'overview' ? null : (
      <>
      <CollapsibleReportSection
        title="Week by week"
        defaultOpen
        count={grid.length}
        actions={<ExportMenu termId={termId} tab="attendance" onError={onError} />}
        meta={`Weeks below the school’s ${line}% line are shaded.`}
      >
        <PaginatedTable
          label="Week by week"
          items={grid}
          pageSize={10}
          tableClassName="ms-perf-week"
          rowKey={(row) => row.className}
          empty={<p>No classes in scope this term.</p>}
          columns={
            <tr>
              <th>Class</th>
              {weeks.map((w) => (
                <th key={w}>
                  w/c {w.slice(8, 10)} {w.slice(5, 7)}
                </th>
              ))}
            </tr>
          }
          renderCells={(row) => (
            <>
              <td>{row.className}</td>
              {row.weeks.map((cell) => (
                <td key={cell.monday} className={cell.belowLine ? 'ms-perf-below' : undefined}>
                  {cell.schoolDays === 0 ? '—' : cell.taken}
                </td>
              ))}
            </>
          )}
        />
      </CollapsibleReportSection>
      <CollapsibleReportSection
        title={`Often absent — below ${line}%`}
        defaultOpen={false}
        count={absent.length}
        meta={
          <>
            Students whose attendance this term is under the school’s line, lowest first.{' '}
            {admin ? (
              <button type="button" className="ms-perf-change-line" onClick={onChangeLine}>
                Change the line.
              </button>
            ) : null}
          </>
        }
      >
        <PaginatedTable
          label="Often absent"
          items={absent}
          rowKey={(s) => `${s.name}-${s.className}`}
          empty={<p>No student is below {line}% this term.</p>}
          columns={
            <tr>
              <th>Student</th>
              <th>Class</th>
              <th>Attended</th>
              <th>%</th>
            </tr>
          }
          renderCells={(s) => (
            <>
              <td>{s.name}</td>
              <td>{s.className}</td>
              <td>
                {s.attended} of {s.marked}
              </td>
              <td>{s.percent}</td>
            </>
          )}
        />
      </CollapsibleReportSection>
      <CollapsibleReportSection
        title="Days with no register"
        defaultOpen={false}
        count={missing.length}
        meta="School days so far this term on which a class’s register was not taken. Weekends are not counted."
      >
        <PaginatedTable
          label="Days with no register"
          items={missing}
          rowKey={(m) => m.className}
          empty={<p>Every class has a register on each weekday so far.</p>}
          columns={
            <tr>
              <th>Class</th>
              <th>Days</th>
              <th>Dates</th>
            </tr>
          }
          renderCells={(m) => (
            <>
              <td>{m.className}</td>
              <td>{m.days}</td>
              <td>
                {m.dates.slice(0, 8).join(', ')}
                {m.dates.length > 8 ? `, and ${m.dates.length - 8} more` : ''}
              </td>
            </>
          )}
        />
      </CollapsibleReportSection>
      </>
      )}
      {subTab === 'by-student' ? (
        <CollapsibleReportSection
          title="By student"
          defaultOpen
          count={allStudents.length}
          meta="Term-to-date daily register marks. Attending share = present, late, and excused. Students with no marks in scope are omitted."
        >
          <PaginatedTable
            label="Students attendance"
            items={allStudents}
            rowKey={(s) => `${s.name}-${s.admissionNumber}`}
            empty={<p>No saved marks in scope this term yet.</p>}
            columns={
              <tr>
                <th>Student</th>
                <th>Class</th>
                <th>Admission no.</th>
                <th>Attended</th>
                <th>%</th>
              </tr>
            }
            renderCells={(s) => (
              <>
                <td>{s.name}</td>
                <td>{s.className}</td>
                <td>{s.admissionNumber}</td>
                <td>
                  {s.attended} of {s.marked}
                </td>
                <td>{s.percent == null ? '—' : `${s.percent}%`}</td>
              </>
            )}
          />
        </CollapsibleReportSection>
      ) : null}
      {subTab === 'trends' ? (
        <CollapsibleReportSection
          title="Trends"
          defaultOpen
          count={trendPoints.length}
          meta="Weekly attending share across classes in your scope. Days without a saved register are omitted."
        >
          <PaginatedTable
            label="Weekly trends"
            items={trendPoints}
            rowKey={(row) => row.period}
            empty={<p>No weekly marks in this term yet.</p>}
            columns={
              <tr>
                <th>Week starting</th>
                <th>Marks</th>
                <th>Attending %</th>
              </tr>
            }
            renderCells={(row) => (
              <>
                <td>{row.period}</td>
                <td>{row.marked}</td>
                <td>{row.attendedPercent == null ? '—' : `${row.attendedPercent}%`}</td>
              </>
            )}
          />
          {weekdayBars.length > 0 ? (
            <CollapsibleReportSection title="By weekday" defaultOpen={false} count={weekdayBars.length}>
              <ul className="ms-att-reason-bars">
                {weekdayBars.map((row) => (
                  <li key={row.label}>
                    <span>{row.label}</span>
                    <span className="ms-att-track" aria-hidden="true">
                      <span style={{ width: `${Math.min(100, row.attendedPercent ?? 0)}%` }} />
                    </span>
                    <strong>{row.attendedPercent == null ? '—' : `${row.attendedPercent}%`}</strong>
                  </li>
                ))}
              </ul>
            </CollapsibleReportSection>
          ) : null}
          {classCompare.length > 0 ? (
            <CollapsibleReportSection title="Class comparison" defaultOpen={false} count={classCompare.length}>
              <PaginatedTable
                label="Class comparison"
                items={classCompare}
                rowKey={(row) => row.className}
                columns={
                  <tr>
                    <th>Class</th>
                    <th>Register days</th>
                    <th>Attending %</th>
                  </tr>
                }
                renderCells={(row) => (
                  <>
                    <td>{row.className}</td>
                    <td>{row.registerDays}</td>
                    <td>{row.attendedPercent == null ? '—' : `${row.attendedPercent}%`}</td>
                  </>
                )}
              />
            </CollapsibleReportSection>
          ) : null}
        </CollapsibleReportSection>
      ) : null}
      {subTab === 'group' ? (
        <CollapsibleReportSection
          title="Group"
          defaultOpen
          count={groupSummary.length}
          meta="Class-group totals from the saved attendance report."
        >
          <PaginatedTable
            label="Attendance group"
            items={groupSummary}
            rowKey={(row) => `${row.className}-${row.sessionDate}`}
            columns={
              <tr>
                <th>Class</th>
                <th>Date</th>
                <th>Present</th>
                <th>Absent</th>
                <th>Late</th>
                <th>Excused</th>
              </tr>
            }
            renderCells={(row) => (
              <>
                <td>{row.className}</td>
                <td>{String(row.sessionDate).slice(0, 10)}</td>
                <td>{row.present}</td>
                <td>{row.absent}</td>
                <td>{row.late}</td>
                <td>{row.excused}</td>
              </>
            )}
          />
        </CollapsibleReportSection>
      ) : null}
      {subTab === 'detail' ? (
        <CollapsibleReportSection
          title="Detail"
          defaultOpen
          count={detailRows.length}
          meta="Pupil marks from the saved attendance report."
        >
          <PaginatedTable
            label="Attendance detail"
            items={detailRows}
            rowKey={(row) => `${row.admissionNumber}-${row.sessionDate}-${row.className}`}
            columns={
              <tr>
                <th>Date</th>
                <th>Class</th>
                <th>Admission no.</th>
                <th>Pupil</th>
                <th>Mark</th>
              </tr>
            }
            renderCells={(row) => (
              <>
                <td>{String(row.sessionDate).slice(0, 10)}</td>
                <td>{row.className}</td>
                <td>{row.admissionNumber}</td>
                <td>
                  {row.givenName} {row.familyName}
                </td>
                <td>{row.status}</td>
              </>
            )}
          />
        </CollapsibleReportSection>
      ) : null}
      {subTab === 'by-class' ? (
        <CollapsibleReportSection
          title="By class"
          defaultOpen
          count={grid.length}
          meta="Week-by-week register counts from saved daily registers."
        >
          <PaginatedTable
            label="By class week grid"
            items={grid}
            pageSize={10}
            tableClassName="ms-perf-week"
            rowKey={(row) => row.className}
            columns={
              <tr>
                <th>Class</th>
                {weeks.map((w) => (
                  <th key={w}>
                    w/c {w.slice(8, 10)} {w.slice(5, 7)}
                  </th>
                ))}
              </tr>
            }
            renderCells={(row) => (
              <>
                <td>{row.className}</td>
                {row.weeks.map((cell) => (
                  <td key={cell.monday} className={cell.belowLine ? 'ms-perf-below' : undefined}>
                    {cell.schoolDays === 0 ? '—' : cell.taken}
                  </td>
                ))}
              </>
            )}
          />
        </CollapsibleReportSection>
      ) : null}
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
    <CollapsibleReportSection
      title="Students per level"
      defaultOpen
      count={levels.length}
      actions={<ExportMenu termId={termId} tab="enrolment" onError={onError} />}
    >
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
    </CollapsibleReportSection>
  );
}
