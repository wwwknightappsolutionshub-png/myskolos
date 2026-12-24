import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { listClassGroups } from './academics.js';
import { accountHasRole } from './school-setup.js';
import { assertCanManageOfferingAssessments, listActiveFormTeacherClassIds } from './assignments.js';
import {
  accountCoversOfferingOnDate,
  listCoveredOfferingIdsOnDate,
} from './timetable-substitutions.js';

export const ATTENDANCE_STATUSES = ['present', 'absent', 'late', 'excused'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export const ABSENCE_REASONS = [
  'illness',
  'medical_appointment',
  'family_matter',
  'transport',
  'other',
] as const;
export type AbsenceReason = (typeof ABSENCE_REASONS)[number];

/** Reason is stored only for absent or excused. Excused is always authorised. Absent defaults to unauthorised. */
export function normalizeAbsenceMark(input: {
  status: AttendanceStatus;
  absenceReason?: string | null;
  absenceAuthorised?: boolean | null;
}): { absenceReason: AbsenceReason | null; absenceAuthorised: boolean | null } {
  const raw = input.absenceReason == null ? '' : String(input.absenceReason).trim();
  const reason = raw ? raw : null;
  if (input.status === 'present' || input.status === 'late') {
    if (reason || input.absenceAuthorised != null) {
      throw new TenantAccessError(
        'ATTENDANCE_REASON_INVALID',
        'A reason applies only to an absence',
      );
    }
    return { absenceReason: null, absenceAuthorised: null };
  }
  if (reason && !ABSENCE_REASONS.includes(reason as AbsenceReason)) {
    throw new TenantAccessError('ATTENDANCE_REASON_INVALID', 'invalid absence reason');
  }
  if (input.status === 'excused') {
    return { absenceReason: reason as AbsenceReason | null, absenceAuthorised: true };
  }
  return {
    absenceReason: reason as AbsenceReason | null,
    absenceAuthorised: input.absenceAuthorised === true,
  };
}

function isoDate(d: Date | string): string {
  if (typeof d === 'string') return d.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function requireDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new TenantAccessError('ATTENDANCE_DATE_INVALID', 'date must be YYYY-MM-DD');
  }
  return value;
}

/** Calendar day in Africa/Lagos — attendance is a school-day register, not a UTC timestamp. */
export function attendanceCalendarToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function attendanceDayWindow(
  date: string,
  today: string = attendanceCalendarToday(),
): 'future' | 'today' | 'past' {
  const d = requireDate(date);
  if (d > today) return 'future';
  if (d < today) return 'past';
  return 'today';
}

function normalizeTeacherComment(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const t = raw.trim();
  if (!t) return null;
  if (t.length > 500) {
    throw new TenantAccessError('ATTENDANCE_COMMENT_INVALID', 'comment must be 500 characters or fewer');
  }
  return t;
}

async function teacherRegisterLocked(client: PoolClient, accountId: string): Promise<boolean> {
  return !(await accountHasRole(client, accountId, 'school_admin'));
}

function requireStatus(value: string): AttendanceStatus {
  if (!ATTENDANCE_STATUSES.includes(value as AttendanceStatus)) {
    throw new TenantAccessError('ATTENDANCE_STATUS_INVALID', 'invalid attendance status');
  }
  return value as AttendanceStatus;
}

export interface EligiblePupil {
  studentId: string;
  enrolmentId: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  status: AttendanceStatus | null;
  absenceReason: AbsenceReason | null;
  absenceAuthorised: boolean | null;
  recordedAt: string | null;
  clockedInAt: string | null;
  clockedOutAt: string | null;
}

export interface AttendanceRegister {
  sessionId: string | null;
  classGroupId: string;
  className: string;
  academicYearId: string;
  date: string;
  teacherComment: string | null;
  dayWindow: 'future' | 'today' | 'past';
  pupils: EligiblePupil[];
  summary: Record<AttendanceStatus | 'unmarked', number>;
}

export interface AttendanceHistoryItem {
  date: string;
  classGroupId: string;
  className: string;
  status: AttendanceStatus;
}

function emptySummary(): Record<AttendanceStatus | 'unmarked', number> {
  return { present: 0, absent: 0, late: 0, excused: 0, unmarked: 0 };
}

function summarise(pupils: EligiblePupil[]): Record<AttendanceStatus | 'unmarked', number> {
  const summary = emptySummary();
  for (const p of pupils) {
    if (!p.status) summary.unmarked += 1;
    else summary[p.status] += 1;
  }
  return summary;
}

export async function listAttendanceClasses(client: PoolClient, accountId: string) {
  const classes = await listClassGroups(client);
  const years = await client.query(
    `SELECT id, name, to_char(starts_on, 'YYYY-MM-DD') AS starts_on, to_char(ends_on, 'YYYY-MM-DD') AS ends_on
     FROM academic_years`,
  );
  const yearMeta = new Map(
    years.rows.map((r) => [
      String(r.id),
      {
        name: String(r.name),
        startsOn: String(r.starts_on),
        endsOn: String(r.ends_on),
      },
    ]),
  );
  const mapped = classes.map((c) => {
    const year = yearMeta.get(c.academicYearId);
    return {
      ...c,
      academicYearName: year?.name ?? '',
      academicYearStartsOn: year?.startsOn ?? null,
      academicYearEndsOn: year?.endsOn ?? null,
    };
  });
  if (await accountHasRole(client, accountId, 'school_admin')) return mapped;
  const allowed = new Set(await listActiveFormTeacherClassIds(client, accountId));
  return mapped.filter((c) => allowed.has(c.id));
}

async function loadClassContext(client: PoolClient, classGroupId: string, date: string) {
  const klass = await client.query(
    `SELECT c.id, c.name, c.academic_year_id, y.starts_on, y.ends_on
     FROM class_groups c
     JOIN academic_years y ON y.id = c.academic_year_id
     WHERE c.id = $1`,
    [classGroupId],
  );
  if (!klass.rows[0]) throw new TenantAccessError('CLASS_NOT_FOUND', 'class not found');
  const row = klass.rows[0];
  const starts = isoDate(row.starts_on);
  const ends = isoDate(row.ends_on);
  if (date < starts || date > ends) {
    throw new TenantAccessError(
      'ATTENDANCE_DATE_INVALID',
      'date is outside the class academic year',
    );
  }
  return {
    classGroupId: String(row.id),
    className: String(row.name),
    academicYearId: String(row.academic_year_id),
  };
}

async function eligibleEnrolments(
  client: PoolClient,
  classGroupId: string,
  date: string,
): Promise<
  Array<{
    enrolmentId: string;
    studentId: string;
    admissionNumber: string;
    givenName: string;
    familyName: string;
  }>
> {
  const result = await client.query(
    `SELECT e.id AS enrolment_id, s.id AS student_id, s.admission_number, s.given_name, s.family_name
     FROM student_enrolments e
     JOIN student_profiles s ON s.id = e.student_id
     WHERE e.class_group_id = $1
       AND e.status = 'enrolled'
       AND e.started_on <= $2::date
       AND (e.ended_on IS NULL OR e.ended_on >= $2::date)
     ORDER BY s.family_name ASC, s.given_name ASC`,
    [classGroupId, date],
  );
  return result.rows.map((r) => ({
    enrolmentId: String(r.enrolment_id),
    studentId: String(r.student_id),
    admissionNumber: String(r.admission_number),
    givenName: String(r.given_name),
    familyName: String(r.family_name),
  }));
}

export async function getAttendanceRegister(
  client: PoolClient,
  classGroupId: string,
  dateRaw: string,
): Promise<AttendanceRegister> {
  const date = requireDate(dateRaw);
  const ctx = await loadClassContext(client, classGroupId, date);
  const eligible = await eligibleEnrolments(client, classGroupId, date);
  const session = await client.query(
    `SELECT id, teacher_comment FROM attendance_sessions
     WHERE class_group_id = $1 AND session_date = $2::date`,
    [classGroupId, date],
  );
  const sessionId = session.rows[0] ? String(session.rows[0].id) : null;
  const teacherComment = session.rows[0]?.teacher_comment
    ? String(session.rows[0].teacher_comment)
    : null;
  const marks = new Map<
    string,
    {
      status: AttendanceStatus;
      updatedAt: string;
      absenceReason: AbsenceReason | null;
      absenceAuthorised: boolean | null;
      clockedInAt: string | null;
      clockedOutAt: string | null;
    }
  >();
  if (sessionId) {
    const recs = await client.query(
      `SELECT student_id, status, absence_reason, absence_authorised, updated_at, clocked_in_at, clocked_out_at
       FROM attendance_records WHERE session_id = $1`,
      [sessionId],
    );
    for (const r of recs.rows) {
      marks.set(String(r.student_id), {
        status: r.status as AttendanceStatus,
        absenceReason: r.absence_reason ? (String(r.absence_reason) as AbsenceReason) : null,
        absenceAuthorised: r.absence_authorised == null ? null : Boolean(r.absence_authorised),
        updatedAt: new Date(r.updated_at).toISOString(),
        clockedInAt: r.clocked_in_at ? new Date(r.clocked_in_at as string).toISOString() : null,
        clockedOutAt: r.clocked_out_at ? new Date(r.clocked_out_at as string).toISOString() : null,
      });
    }
  }
  const pupils: EligiblePupil[] = eligible.map((e) => {
    const mark = marks.get(e.studentId);
    return {
      studentId: e.studentId,
      enrolmentId: e.enrolmentId,
      admissionNumber: e.admissionNumber,
      givenName: e.givenName,
      familyName: e.familyName,
      status: mark?.status ?? null,
      absenceReason: mark?.absenceReason ?? null,
      absenceAuthorised: mark?.absenceAuthorised ?? null,
      recordedAt: mark?.updatedAt ?? null,
      clockedInAt: mark?.clockedInAt ?? null,
      clockedOutAt: mark?.clockedOutAt ?? null,
    };
  });
  return {
    sessionId,
    classGroupId: ctx.classGroupId,
    className: ctx.className,
    academicYearId: ctx.academicYearId,
    date,
    teacherComment,
    dayWindow: attendanceDayWindow(date),
    pupils,
    summary: summarise(pupils),
  };
}

export async function saveAttendanceRegister(
  client: PoolClient,
  accountId: string,
  input: {
    classGroupId: string;
    date: string;
    records: Array<{
      studentId: string;
      status: string;
      absenceReason?: string | null;
      absenceAuthorised?: boolean | null;
    }>;
    teacherComment?: string | null;
  },
): Promise<AttendanceRegister> {
  const date = requireDate(input.date);
  const teacherLocked = await teacherRegisterLocked(client, accountId);
  const window = attendanceDayWindow(date);
  const teacherComment = normalizeTeacherComment(input.teacherComment);
  if (teacherLocked && window === 'future') {
    throw new TenantAccessError(
      'ATTENDANCE_FUTURE_LOCKED',
      'Class teachers cannot mark or save a register ahead of the current school day',
    );
  }
  if (teacherLocked && window === 'past' && Array.isArray(input.records) && input.records.length > 0) {
    throw new TenantAccessError(
      'ATTENDANCE_PAST_LOCKED',
      'Past dates cannot be marked. Add a comment and save it instead',
    );
  }
  const records = teacherLocked && window === 'past' ? [] : input.records;
  if (!Array.isArray(records) || (records.length === 0 && window !== 'past')) {
    throw new TenantAccessError('ATTENDANCE_EMPTY', 'at least one attendance record is required');
  }
  const seen = new Set<string>();
  const normalized = records.map((r) => {
    const studentId = String(r.studentId ?? '');
    if (!studentId || seen.has(studentId)) {
      throw new TenantAccessError('ATTENDANCE_DUPLICATE', 'duplicate student in payload');
    }
    seen.add(studentId);
    const status = requireStatus(String(r.status ?? ''));
    const absenceMark: {
      status: AttendanceStatus;
      absenceReason?: string | null;
      absenceAuthorised?: boolean | null;
    } = { status };
    if (r.absenceReason !== undefined) absenceMark.absenceReason = r.absenceReason;
    if (r.absenceAuthorised !== undefined) absenceMark.absenceAuthorised = r.absenceAuthorised;
    const absence = normalizeAbsenceMark(absenceMark);
    return { studentId, status, ...absence };
  });

  await client.query('BEGIN');
  try {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))`, [
      input.classGroupId,
      date,
    ]);
    const ctx = await loadClassContext(client, input.classGroupId, date);
    const eligible = await eligibleEnrolments(client, input.classGroupId, date);
    const byStudent = new Map(eligible.map((e) => [e.studentId, e]));
    for (const rec of normalized) {
      if (!byStudent.has(rec.studentId)) {
        throw new TenantAccessError(
          'ATTENDANCE_NOT_ENROLLED',
          'student is not enrolled in this class on this date',
        );
      }
    }

    await client.query(
      `INSERT INTO attendance_sessions (
         id, class_group_id, academic_year_id, session_date, created_by, teacher_comment
       ) VALUES ($1,$2,$3,$4::date,$5,$6)
       ON CONFLICT (class_group_id, session_date) DO UPDATE
       SET teacher_comment = EXCLUDED.teacher_comment, updated_at = now()`,
      [newId(), input.classGroupId, ctx.academicYearId, date, accountId, teacherComment],
    );
    const locked = await client.query(
      `SELECT id FROM attendance_sessions
       WHERE class_group_id = $1 AND session_date = $2::date
       FOR UPDATE`,
      [input.classGroupId, date],
    );
    const sessionId = String(locked.rows[0].id);

    for (const rec of normalized) {
      const enrolment = byStudent.get(rec.studentId)!;
      await client.query(
        `INSERT INTO attendance_records (
           id, session_id, student_id, enrolment_id, status, recorded_by,
           absence_reason, absence_authorised
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (session_id, student_id) DO UPDATE
         SET previous_status = CASE
               WHEN attendance_records.status IS DISTINCT FROM EXCLUDED.status
               THEN attendance_records.status ELSE attendance_records.previous_status END,
             corrected_by = CASE
               WHEN attendance_records.status IS DISTINCT FROM EXCLUDED.status
               THEN EXCLUDED.recorded_by ELSE attendance_records.corrected_by END,
             corrected_at = CASE
               WHEN attendance_records.status IS DISTINCT FROM EXCLUDED.status
               THEN now() ELSE attendance_records.corrected_at END,
             status = EXCLUDED.status,
             absence_reason = EXCLUDED.absence_reason,
             absence_authorised = EXCLUDED.absence_authorised,
             updated_at = now()`,
        [
          newId(),
          sessionId,
          rec.studentId,
          enrolment.enrolmentId,
          rec.status,
          accountId,
          rec.absenceReason,
          rec.absenceAuthorised,
        ],
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    if (err instanceof TenantAccessError) throw err;
    throw new TenantAccessError('ATTENDANCE_SAVE_FAILED', 'Register save rolled back');
  }
  return getAttendanceRegister(client, input.classGroupId, date);
}

export async function getStudentAttendanceHistory(
  client: PoolClient,
  studentId: string,
  filterClassIds?: string[] | null,
): Promise<{ studentId: string; history: AttendanceHistoryItem[] }> {
  const student = await client.query(`SELECT id FROM student_profiles WHERE id = $1`, [studentId]);
  if (!student.rows[0]) throw new TenantAccessError('STUDENT_NOT_FOUND', 'Not found');
  const params: unknown[] = [studentId];
  let classFilter = '';
  if (filterClassIds) {
    params.push(filterClassIds);
    classFilter = ` AND s.class_group_id = ANY($${params.length}::uuid[])`;
  }
  const result = await client.query(
    `SELECT s.session_date, s.class_group_id, c.name AS class_name, r.status
     FROM attendance_records r
     JOIN attendance_sessions s ON s.id = r.session_id
     JOIN class_groups c ON c.id = s.class_group_id
     WHERE r.student_id = $1${classFilter}
     ORDER BY s.session_date DESC`,
    params,
  );
  return {
    studentId,
    history: result.rows.map((r) => ({
      date: isoDate(r.session_date),
      classGroupId: String(r.class_group_id),
      className: String(r.class_name),
      status: r.status as AttendanceStatus,
    })),
  };
}

async function assertCanMarkSubjectAttendance(
  client: PoolClient,
  accountId: string,
  offeringId: string,
  date: string,
): Promise<void> {
  try {
    await assertCanManageOfferingAssessments(client, accountId, offeringId, date);
    return;
  } catch (err) {
    if (!(err instanceof TenantAccessError) || err.code !== 'ASSESSMENT_SCOPE_REQUIRED') {
      throw err;
    }
  }
  if (await accountCoversOfferingOnDate(client, accountId, offeringId, date)) return;
  throw new TenantAccessError(
    'ASSESSMENT_SCOPE_REQUIRED',
    'No active teaching assignment or cover substitution for this class-subject offering on that date',
  );
}

async function isSubjectPeriodAttendanceEnabled(client: PoolClient): Promise<boolean> {
  const row = await client.query(
    `SELECT subject_period_attendance FROM performance_settings WHERE id = 1`,
  );
  return Boolean(row.rows[0]?.subject_period_attendance);
}

export interface SubjectPeriodOffering {
  offeringId: string;
  classGroupId: string;
  className: string;
  subjectName: string;
  academicYearId: string;
}

export interface SubjectAttendanceRegister {
  sessionId: string | null;
  offeringId: string;
  classGroupId: string;
  className: string;
  subjectName: string;
  academicYearId: string;
  date: string;
  pupils: EligiblePupil[];
  summary: Record<AttendanceStatus | 'unmarked', number>;
}

async function loadOfferingContext(client: PoolClient, offeringId: string, date: string) {
  const row = await client.query(
    `SELECT o.id, o.class_group_id, o.academic_year_id, c.name AS class_name, sub.name AS subject_name,
            y.starts_on, y.ends_on
     FROM class_subject_offerings o
     JOIN class_groups c ON c.id = o.class_group_id
     JOIN subjects sub ON sub.id = o.subject_id
     JOIN academic_years y ON y.id = o.academic_year_id
     WHERE o.id = $1`,
    [offeringId],
  );
  if (!row.rows[0]) throw new TenantAccessError('OFFERING_NOT_FOUND', 'class subject offering not found');
  const starts = isoDate(row.rows[0].starts_on);
  const ends = isoDate(row.rows[0].ends_on);
  if (date < starts || date > ends) {
    throw new TenantAccessError('ATTENDANCE_DATE_INVALID', 'date is outside the class academic year');
  }
  return {
    offeringId: String(row.rows[0].id),
    classGroupId: String(row.rows[0].class_group_id),
    className: String(row.rows[0].class_name),
    subjectName: String(row.rows[0].subject_name),
    academicYearId: String(row.rows[0].academic_year_id),
  };
}

export async function listSubjectPeriodOfferings(
  client: PoolClient,
  accountId: string,
): Promise<{ enabled: boolean; offerings: SubjectPeriodOffering[] }> {
  const enabled = await isSubjectPeriodAttendanceEnabled(client);
  if (!enabled) return { enabled: false, offerings: [] };
  const admin = await accountHasRole(client, accountId, 'school_admin');
  const result = admin
    ? await client.query(
        `SELECT o.id, o.class_group_id, c.name AS class_name, sub.name AS subject_name, o.academic_year_id
         FROM class_subject_offerings o
         JOIN class_groups c ON c.id = o.class_group_id
         JOIN subjects sub ON sub.id = o.subject_id
         ORDER BY c.name ASC, sub.name ASC`,
      )
    : await client.query(
        `SELECT o.id, o.class_group_id, c.name AS class_name, sub.name AS subject_name, o.academic_year_id
         FROM class_subject_offerings o
         JOIN class_groups c ON c.id = o.class_group_id
         JOIN subjects sub ON sub.id = o.subject_id
         WHERE EXISTS (
           SELECT 1 FROM teaching_assignments t
           JOIN staff_profiles sp ON sp.id = t.staff_profile_id
           WHERE t.class_subject_offering_id = o.id AND t.status = 'active' AND sp.account_id = $1
         )
            OR o.id = ANY($2::uuid[])
         ORDER BY c.name ASC, sub.name ASC`,
        [accountId, await listCoveredOfferingIdsOnDate(client, accountId, attendanceCalendarToday())],
      );
  return {
    enabled: true,
    offerings: result.rows.map((r) => ({
      offeringId: String(r.id),
      classGroupId: String(r.class_group_id),
      className: String(r.class_name),
      subjectName: String(r.subject_name),
      academicYearId: String(r.academic_year_id),
    })),
  };
}

export async function getSubjectAttendanceRegister(
  client: PoolClient,
  accountId: string,
  offeringId: string,
  dateRaw: string,
): Promise<SubjectAttendanceRegister> {
  const date = requireDate(dateRaw);
  const enabled = await isSubjectPeriodAttendanceEnabled(client);
  const admin = await accountHasRole(client, accountId, 'school_admin');
  if (!enabled && !admin) {
    throw new TenantAccessError(
      'SUBJECT_PERIOD_DISABLED',
      'Subject-period attendance is turned off for this school',
    );
  }
  await assertCanMarkSubjectAttendance(client, accountId, offeringId, date);
  const ctx = await loadOfferingContext(client, offeringId, date);
  const eligible = await eligibleEnrolments(client, ctx.classGroupId, date);
  const session = await client.query(
    `SELECT id FROM subject_attendance_sessions
     WHERE class_subject_offering_id = $1 AND session_date = $2::date`,
    [offeringId, date],
  );
  const sessionId = session.rows[0] ? String(session.rows[0].id) : null;
  const marks = new Map<string, { status: AttendanceStatus; updatedAt: string }>();
  if (sessionId) {
    const recs = await client.query(
      `SELECT student_id, status, updated_at FROM subject_attendance_records WHERE session_id = $1`,
      [sessionId],
    );
    for (const r of recs.rows) {
      marks.set(String(r.student_id), {
        status: r.status as AttendanceStatus,
        updatedAt: new Date(r.updated_at).toISOString(),
      });
    }
  }
  const pupils: EligiblePupil[] = eligible.map((e) => {
    const mark = marks.get(e.studentId);
    return {
      studentId: e.studentId,
      enrolmentId: e.enrolmentId,
      admissionNumber: e.admissionNumber,
      givenName: e.givenName,
      familyName: e.familyName,
      status: mark?.status ?? null,
      absenceReason: null,
      absenceAuthorised: null,
      recordedAt: mark?.updatedAt ?? null,
      clockedInAt: null,
      clockedOutAt: null,
    };
  });
  return {
    sessionId,
    offeringId: ctx.offeringId,
    classGroupId: ctx.classGroupId,
    className: ctx.className,
    subjectName: ctx.subjectName,
    academicYearId: ctx.academicYearId,
    date,
    pupils,
    summary: summarise(pupils),
  };
}

export async function saveSubjectAttendanceRegister(
  client: PoolClient,
  accountId: string,
  input: {
    offeringId: string;
    date: string;
    records: Array<{ studentId: string; status: string }>;
  },
): Promise<SubjectAttendanceRegister> {
  if (!(await isSubjectPeriodAttendanceEnabled(client))) {
    throw new TenantAccessError(
      'SUBJECT_PERIOD_DISABLED',
      'Subject-period attendance is turned off for this school',
    );
  }
  const date = requireDate(input.date);
  await assertCanMarkSubjectAttendance(client, accountId, input.offeringId, date);
  if (await teacherRegisterLocked(client, accountId)) {
    const window = attendanceDayWindow(date);
    if (window === 'future') {
      throw new TenantAccessError(
        'ATTENDANCE_FUTURE_LOCKED',
        'Class teachers cannot mark attendance ahead of the current school day',
      );
    }
    if (window === 'past') {
      throw new TenantAccessError(
        'ATTENDANCE_PAST_LOCKED',
        'Past subject-period registers cannot be marked',
      );
    }
  }
  if (!Array.isArray(input.records) || input.records.length === 0) {
    throw new TenantAccessError('ATTENDANCE_EMPTY', 'at least one attendance record is required');
  }
  const seen = new Set<string>();
  const normalized = input.records.map((r) => {
    const studentId = String(r.studentId ?? '');
    if (!studentId || seen.has(studentId)) {
      throw new TenantAccessError('ATTENDANCE_DUPLICATE', 'duplicate student in payload');
    }
    seen.add(studentId);
    return { studentId, status: requireStatus(String(r.status ?? '')) };
  });

  await client.query('BEGIN');
  try {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))`, [
      input.offeringId,
      date,
    ]);
    const ctx = await loadOfferingContext(client, input.offeringId, date);
    const eligible = await eligibleEnrolments(client, ctx.classGroupId, date);
    const byStudent = new Map(eligible.map((e) => [e.studentId, e]));
    for (const rec of normalized) {
      if (!byStudent.has(rec.studentId)) {
        throw new TenantAccessError(
          'ATTENDANCE_NOT_ENROLLED',
          'student is not enrolled in this class on this date',
        );
      }
    }
    await client.query(
      `INSERT INTO subject_attendance_sessions (
         id, class_subject_offering_id, class_group_id, academic_year_id, session_date, created_by
       ) VALUES ($1,$2,$3,$4,$5::date,$6)
       ON CONFLICT (class_subject_offering_id, session_date) DO NOTHING`,
      [newId(), input.offeringId, ctx.classGroupId, ctx.academicYearId, date, accountId],
    );
    const locked = await client.query(
      `SELECT id FROM subject_attendance_sessions
       WHERE class_subject_offering_id = $1 AND session_date = $2::date
       FOR UPDATE`,
      [input.offeringId, date],
    );
    const sessionId = String(locked.rows[0].id);
    for (const rec of normalized) {
      const enrolment = byStudent.get(rec.studentId)!;
      await client.query(
        `INSERT INTO subject_attendance_records (
           id, session_id, student_id, enrolment_id, status, recorded_by
         ) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (session_id, student_id) DO UPDATE
         SET previous_status = CASE
               WHEN subject_attendance_records.status IS DISTINCT FROM EXCLUDED.status
               THEN subject_attendance_records.status ELSE subject_attendance_records.previous_status END,
             corrected_by = CASE
               WHEN subject_attendance_records.status IS DISTINCT FROM EXCLUDED.status
               THEN EXCLUDED.recorded_by ELSE subject_attendance_records.corrected_by END,
             corrected_at = CASE
               WHEN subject_attendance_records.status IS DISTINCT FROM EXCLUDED.status
               THEN now() ELSE subject_attendance_records.corrected_at END,
             status = EXCLUDED.status,
             updated_at = now()`,
        [newId(), sessionId, rec.studentId, enrolment.enrolmentId, rec.status, accountId],
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    if (err instanceof TenantAccessError) throw err;
    throw new TenantAccessError('ATTENDANCE_SAVE_FAILED', 'Register save rolled back');
  }
  return getSubjectAttendanceRegister(client, accountId, input.offeringId, date);
}
