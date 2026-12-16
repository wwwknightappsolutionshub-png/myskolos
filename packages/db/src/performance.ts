import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';
import { staffProfileForAccount } from './staff.js';
import { compareClassLadderNames, getAcademicTerm, todayIsoDate } from './academics.js';
import { escapeCsvCell } from './file-validation.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const PERFORMANCE_TABS = ['recording', 'academic', 'attendance', 'enrolment'] as const;
export type PerformanceTab = (typeof PERFORMANCE_TABS)[number];
export const PERFORMANCE_EXPORT_FORMATS = ['csv', 'excel', 'pdf'] as const;
export type PerformanceExportFormat = (typeof PERFORMANCE_EXPORT_FORMATS)[number];
export const RECORDING_CATEGORIES = ['all', 'registers', 'scores', 'report_cards'] as const;
export type RecordingCategory = (typeof RECORDING_CATEGORIES)[number];

/** Versioned recording-completeness catalogue. LOCAL-DEFAULT, not a statutory/owner policy. */
export const RECORDING_COMPLETENESS_POLICY = 'myskolos.recording-completeness.v1';

export const RECORDING_METRIC_DEFINITIONS = [
  {
    id: 'registers',
    title: 'Daily registers',
    completeWhen: 'A class has one attendance session on each weekday from term start through today (or term end).',
    incompleteWhen: 'A weekday in that window has no attendance session for the class.',
    source: 'attendance_sessions',
    notes: 'Weekends are not counted. Public holidays are not stored, so they still appear as school days.',
    href: '/app/attendance',
  },
  {
    id: 'scores',
    title: 'Score entry',
    completeWhen: 'Every enrolled student in the term window has a score for each assessment on a class-subject offering with an active teaching assignment.',
    incompleteWhen: 'A score row is missing. Missing is not treated as zero.',
    source: 'assessment_definitions × student_enrolments minus assessment_scores',
    notes: 'Draft, open and closed assessments count. Offerings without a subject teacher are excluded from expected.',
    href: '/app/assessments',
  },
  {
    id: 'report_cards',
    title: 'Report cards',
    completeWhen: 'Every enrolled student in the term window has a report-card row for the term (draft or issued).',
    incompleteWhen: 'The student has no report-card row for the term.',
    source: 'report_cards',
    notes: 'Recording counts draft or issued as present. Academic averages use issued cards only.',
    href: '/app/report-cards',
  },
  {
    id: 'academic_averages',
    title: 'Academic averages (released only)',
    completeWhen: 'Shown on the Academic tab from issued report cards only.',
    incompleteWhen: 'Draft cards and unpublished result snapshots are excluded.',
    source: 'report_cards.status = issued',
    notes: 'Not a grading formula. Payload average is used when it is a number.',
    href: '/app/report-cards',
  },
] as const;

export function missingSchoolDays(schoolDays: string[], takenDates: Iterable<string>): string[] {
  const taken = new Set(takenDates);
  return schoolDays.filter((d) => !taken.has(d));
}

export function recordingTotalsAgree(input: {
  registerExpected: number;
  registersTaken: number;
  missingRegisterDays: number;
  scoresExpected: number;
  scoresEntered: number;
  scoresMissing: number;
  cardsEnrolled: number;
  cardsDraft: number;
  cardsIssued: number;
  cardsNone: number;
}): boolean {
  return (
    input.registersTaken + input.missingRegisterDays === input.registerExpected &&
    input.scoresEntered + input.scoresMissing === input.scoresExpected &&
    input.cardsDraft + input.cardsIssued + input.cardsNone === input.cardsEnrolled
  );
}

function requireUuid(value: string, field: string): string {
  if (!UUID_RE.test(value)) throw new TenantAccessError('VALIDATION_ERROR', `${field} is invalid`);
  return value;
}

function isoDate(value: Date | string): string {
  if (typeof value === 'string') return value.slice(0, 10);
  const y = value.getFullYear();
  const m = String(value.getMonth() + 1).padStart(2, '0');
  const d = String(value.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(iso: string, days: number): string {
  const t = Date.parse(`${iso}T00:00:00Z`);
  return new Date(t + days * 86_400_000).toISOString().slice(0, 10);
}

function utcWeekday(iso: string): number {
  return new Date(`${iso}T00:00:00Z`).getUTCDay();
}

/** Monday–Friday dates from startsOn through min(endsOn, asOf), inclusive. */
export function enumerateSchoolDays(startsOn: string, endsOn: string, asOf: string): string[] {
  const last = asOf < endsOn ? asOf : endsOn;
  if (last < startsOn) return [];
  const days: string[] = [];
  for (let d = startsOn; d <= last; d = addDays(d, 1)) {
    const wd = utcWeekday(d);
    if (wd !== 0 && wd !== 6) days.push(d);
  }
  return days;
}

export function weekCommencingMonday(iso: string): string {
  const wd = utcWeekday(iso);
  const back = wd === 0 ? 6 : wd - 1;
  return addDays(iso, -back);
}

async function requireViewer(
  client: PoolClient,
  accountId: string,
): Promise<{ admin: boolean }> {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  if (admin) return { admin: true };
  if (await accountHasRole(client, accountId, 'teacher')) return { admin: false };
  throw new TenantAccessError(
    'PERFORMANCE_FORBIDDEN',
    'Reports & Performance requires school_admin or teacher',
  );
}

async function scopedClassIds(
  client: PoolClient,
  accountId: string,
  academicYearId: string,
  admin: boolean,
): Promise<string[] | null> {
  if (admin) return null;
  const staff = await staffProfileForAccount(client, accountId);
  if (!staff) return [];
  const rows = await client.query<{ id: string }>(
    `SELECT DISTINCT x.id
     FROM (
       SELECT f.class_group_id AS id
       FROM form_teacher_assignments f
       WHERE f.staff_profile_id = $1 AND f.status = 'active' AND f.academic_year_id = $2
       UNION
       SELECT o.class_group_id AS id
       FROM teaching_assignments t
       JOIN class_subject_offerings o ON o.id = t.class_subject_offering_id
       WHERE t.staff_profile_id = $1 AND t.status = 'active' AND t.academic_year_id = $2
     ) x`,
    [staff.id, academicYearId],
  );
  return rows.rows.map((r) => String(r.id));
}

async function classRows(
  client: PoolClient,
  academicYearId: string,
  classIds: string[] | null,
): Promise<Array<{ id: string; name: string; gradeName: string; gradeId: string }>> {
  const params: unknown[] = [academicYearId];
  let sql = `SELECT c.id, c.name, g.display_name AS grade_name, g.id AS grade_id
     FROM class_groups c
     JOIN grade_levels g ON g.id = c.grade_level_id
     WHERE c.academic_year_id = $1 AND c.status = 'active'`;
  if (classIds) {
    if (classIds.length === 0) return [];
    params.push(classIds);
    sql += ` AND c.id = ANY($2::uuid[])`;
  }
  sql += ` ORDER BY g.sequence_no ASC, c.name ASC`;
  const result = await client.query(sql, params);
  return result.rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    gradeName: String(r.grade_name),
    gradeId: String(r.grade_id),
  }));
}

export async function isSubjectPeriodAttendanceEnabled(client: PoolClient): Promise<boolean> {
  const row = await client.query(
    `SELECT subject_period_attendance FROM performance_settings WHERE id = 1`,
  );
  return Boolean(row.rows[0]?.subject_period_attendance);
}

export async function getPerformanceSettings(
  client: PoolClient,
  accountId: string,
): Promise<{ attendanceLinePercent: number; subjectPeriodAttendance: boolean }> {
  await requireViewer(client, accountId);
  const row = await client.query(
    `SELECT attendance_line_percent, subject_period_attendance FROM performance_settings WHERE id = 1`,
  );
  return {
    attendanceLinePercent: Number(row.rows[0]?.attendance_line_percent ?? 90),
    subjectPeriodAttendance: Boolean(row.rows[0]?.subject_period_attendance),
  };
}

export async function updatePerformanceSettings(
  client: PoolClient,
  accountId: string,
  patch: {
    attendanceLinePercent?: number | undefined;
    subjectPeriodAttendance?: boolean | undefined;
  },
): Promise<{ attendanceLinePercent: number; subjectPeriodAttendance: boolean }> {
  if (!(await accountHasRole(client, accountId, 'school_admin'))) {
    throw new TenantAccessError(
      'PERFORMANCE_ADMIN_REQUIRED',
      'only school_admin can change attendance report settings',
    );
  }
  if (
    patch.attendanceLinePercent !== undefined &&
    (!Number.isInteger(patch.attendanceLinePercent) ||
      patch.attendanceLinePercent < 50 ||
      patch.attendanceLinePercent > 100)
  ) {
    throw new TenantAccessError('VALIDATION_ERROR', 'attendance line must be a whole percent 50–100');
  }
  await client.query(
    `INSERT INTO performance_settings (id, attendance_line_percent, subject_period_attendance, updated_by, updated_at)
     VALUES (1, COALESCE($1, 90), COALESCE($2, false), $3, now())
     ON CONFLICT (id) DO UPDATE SET
       attendance_line_percent = COALESCE($1, performance_settings.attendance_line_percent),
       subject_period_attendance = COALESCE($2, performance_settings.subject_period_attendance),
       updated_by = EXCLUDED.updated_by,
       updated_at = now()`,
    [
      patch.attendanceLinePercent ?? null,
      patch.subjectPeriodAttendance ?? null,
      accountId,
    ],
  );
  return getPerformanceSettings(client, accountId);
}

export async function listPerformanceContext(client: PoolClient, accountId: string) {
  const { admin } = await requireViewer(client, accountId);
  const years = await client.query(
    `SELECT id, name, starts_on, ends_on, is_current FROM academic_years ORDER BY starts_on DESC`,
  );
  const terms = await client.query(
    `SELECT id, academic_year_id, name, starts_on, ends_on, sequence_no, is_current
     FROM academic_terms ORDER BY starts_on DESC, sequence_no DESC`,
  );
  const settings = await getPerformanceSettings(client, accountId);
  const today = todayIsoDate();
  const currentTerm =
    terms.rows.find((r) => Boolean(r.is_current)) ??
    terms.rows.find((r) => isoDate(r.starts_on as Date) <= today && isoDate(r.ends_on as Date) >= today) ??
    terms.rows[0] ??
    null;
  return {
    admin,
    attendanceLinePercent: settings.attendanceLinePercent,
    subjectPeriodAttendance: settings.subjectPeriodAttendance,
    currentTermId: currentTerm ? String(currentTerm.id) : '',
    years: years.rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      isCurrent: Boolean(r.is_current),
    })),
    terms: terms.rows.map((r) => ({
      id: String(r.id),
      academicYearId: String(r.academic_year_id),
      name: String(r.name),
      startsOn: isoDate(r.starts_on as Date),
      endsOn: isoDate(r.ends_on as Date),
      isCurrent: Boolean(r.is_current),
    })),
  };
}

function failClosed(err: unknown): never {
  if (err instanceof TenantAccessError) throw err;
  throw new TenantAccessError('PERFORMANCE_UNAVAILABLE', 'Unable to load this report');
}

async function loadTermScope(client: PoolClient, accountId: string, termIdRaw: string) {
  try {
  const { admin } = await requireViewer(client, accountId);
  const term = await getAcademicTerm(client, requireUuid(termIdRaw, 'academicTermId'));
  const year = await client.query(`SELECT id, name FROM academic_years WHERE id = $1`, [
    term.academicYearId,
  ]);
  const classIds = await scopedClassIds(client, accountId, term.academicYearId, admin);
  const classes = await classRows(client, term.academicYearId, classIds);
  const today = todayIsoDate();
  const asOf = today < term.endsOn ? today : term.endsOn;
  const schoolDays = enumerateSchoolDays(term.startsOn, term.endsOn, asOf);
  const settings = await getPerformanceSettings(client, accountId);
  return {
    admin,
    term,
    yearName: year.rows[0] ? String(year.rows[0].name) : '',
    classes,
    schoolDays,
    asOf,
    attendanceLinePercent: settings.attendanceLinePercent,
  };
  } catch (err) {
    failClosed(err);
  }
}

export async function performanceRecording(
  client: PoolClient,
  accountId: string,
  academicTermId: string,
  view: 'school' | 'teachers',
  category: RecordingCategory = 'all',
) {
  const scope = await loadTermScope(client, accountId, academicTermId);
  const classIds = scope.classes.map((c) => c.id);
  const enrolled = classIds.length
    ? await client.query(
        `SELECT e.class_group_id, count(*)::int AS n
         FROM student_enrolments e
         WHERE e.academic_year_id = $1 AND e.status = 'enrolled'
           AND e.class_group_id = ANY($2::uuid[])
           AND e.started_on <= $3::date
           AND (e.ended_on IS NULL OR e.ended_on >= $4::date)
         GROUP BY e.class_group_id`,
        [scope.term.academicYearId, classIds, scope.term.endsOn, scope.term.startsOn],
      )
    : { rows: [] as Array<{ class_group_id: string; n: number }> };
  const enrolledBy = new Map(enrolled.rows.map((r) => [String(r.class_group_id), Number(r.n)]));

  const form = classIds.length
    ? await client.query(
        `SELECT class_group_id FROM form_teacher_assignments
         WHERE status = 'active' AND academic_year_id = $1 AND class_group_id = ANY($2::uuid[])`,
        [scope.term.academicYearId, classIds],
      )
    : { rows: [] as Array<{ class_group_id: string }> };
  const formSet = new Set(form.rows.map((r) => String(r.class_group_id)));

  const teach = classIds.length
    ? await client.query(
        `SELECT DISTINCT o.class_group_id
         FROM teaching_assignments t
         JOIN class_subject_offerings o ON o.id = t.class_subject_offering_id
         WHERE t.status = 'active' AND t.academic_year_id = $1 AND o.class_group_id = ANY($2::uuid[])`,
        [scope.term.academicYearId, classIds],
      )
    : { rows: [] as Array<{ class_group_id: string }> };
  const teachSet = new Set(teach.rows.map((r) => String(r.class_group_id)));

  const sessionDates = classIds.length
    ? await client.query(
        `SELECT class_group_id, session_date
         FROM attendance_sessions
         WHERE academic_year_id = $1 AND class_group_id = ANY($2::uuid[])
           AND session_date BETWEEN $3::date AND $4::date`,
        [scope.term.academicYearId, classIds, scope.term.startsOn, scope.asOf],
      )
    : { rows: [] as Array<{ class_group_id: string; session_date: Date }> };
  const datesByClass = new Map<string, Set<string>>();
  for (const row of sessionDates.rows) {
    const cid = String(row.class_group_id);
    if (!datesByClass.has(cid)) datesByClass.set(cid, new Set());
    datesByClass.get(cid)!.add(isoDate(row.session_date));
  }

  const cards = classIds.length
    ? await client.query(
        `SELECT class_group_id, status, count(*)::int AS n
         FROM report_cards
         WHERE academic_term_id = $1 AND class_group_id = ANY($2::uuid[])
         GROUP BY class_group_id, status`,
        [scope.term.id, classIds],
      )
    : { rows: [] as Array<{ class_group_id: string; status: string; n: number }> };

  const expectedScores = classIds.length
    ? await client.query(
        `SELECT c.id AS class_group_id,
                count(*)::int AS expected,
                count(sc.id)::int AS entered
         FROM class_groups c
         JOIN student_enrolments e
           ON e.class_group_id = c.id
          AND e.status = 'enrolled'
          AND e.academic_year_id = $2
          AND e.started_on <= $4::date
          AND (e.ended_on IS NULL OR e.ended_on >= $5::date)
         JOIN assessment_definitions a ON a.academic_term_id = $1
         JOIN class_subject_offerings o
           ON o.id = a.class_subject_offering_id AND o.class_group_id = c.id
         LEFT JOIN assessment_scores sc
           ON sc.assessment_id = a.id AND sc.student_id = e.student_id
         WHERE c.id = ANY($3::uuid[])
           AND EXISTS (
             SELECT 1 FROM teaching_assignments t
             WHERE t.class_subject_offering_id = o.id AND t.status = 'active'
           )
         GROUP BY c.id`,
        [
          scope.term.id,
          scope.term.academicYearId,
          classIds,
          scope.term.endsOn,
          scope.term.startsOn,
        ],
      )
    : { rows: [] as Array<Record<string, unknown>> };

  const scoreBy = new Map(
    expectedScores.rows.map((r) => [
      String(r.class_group_id),
      {
        expected: Number(r.expected),
        entered: Number(r.entered),
      },
    ]),
  );

  const unassignedNotes = classIds.length
    ? await client.query(
        `SELECT c.name AS class_name, sub.name AS subject_name, count(s.id)::int AS n
         FROM assessment_scores s
         JOIN assessment_definitions a ON a.id = s.assessment_id
         JOIN class_subject_offerings o ON o.id = a.class_subject_offering_id
         JOIN subjects sub ON sub.id = o.subject_id
         JOIN class_groups c ON c.id = o.class_group_id
         WHERE a.academic_term_id = $1 AND o.class_group_id = ANY($2::uuid[])
           AND NOT EXISTS (
             SELECT 1 FROM teaching_assignments t
             WHERE t.class_subject_offering_id = o.id AND t.status = 'active'
           )
         GROUP BY c.name, sub.name
         ORDER BY c.name, sub.name`,
        [scope.term.id, classIds],
      )
    : { rows: [] as Array<{ class_name: string; subject_name: string; n: number }> };

  const missingForm = scope.classes.filter((c) => (enrolledBy.get(c.id) ?? 0) > 0 && !formSet.has(c.id));
  const missingTeach = scope.classes.filter((c) => (enrolledBy.get(c.id) ?? 0) > 0 && !teachSet.has(c.id));

  const registers = scope.classes.map((c) => {
    const allTaken = datesByClass.get(c.id) ?? new Set<string>();
    const weekdayTaken = scope.schoolDays.filter((d) => allTaken.has(d));
    const last = [...weekdayTaken].sort().at(-1) ?? null;
    return {
      classId: c.id,
      className: c.name,
      students: enrolledBy.get(c.id) ?? 0,
      registersTaken: weekdayTaken.length,
      schoolDays: scope.schoolDays.length,
      lastRegister: last,
    };
  });

  const missingRegisters = scope.classes
    .map((c) => {
      const dates = missingSchoolDays(scope.schoolDays, datesByClass.get(c.id) ?? []);
      return {
        classId: c.id,
        className: c.name,
        days: dates.length,
        dates: dates.slice(0, 60),
        truncated: dates.length > 60,
        href: dates[0]
          ? `/app/attendance?classGroupId=${encodeURIComponent(c.id)}&date=${encodeURIComponent(dates[0])}`
          : `/app/attendance?classGroupId=${encodeURIComponent(c.id)}`,
      };
    })
    .filter((row) => row.days > 0);

  const reportRows = scope.classes.map((c) => {
    const enrolledN = enrolledBy.get(c.id) ?? 0;
    const draft = cards.rows
      .filter((r) => String(r.class_group_id) === c.id && String(r.status) === 'draft')
      .reduce((n, r) => n + Number(r.n), 0);
    const issued = cards.rows
      .filter((r) => String(r.class_group_id) === c.id && String(r.status) === 'issued')
      .reduce((n, r) => n + Number(r.n), 0);
    return {
      classId: c.id,
      className: c.name,
      draft,
      issued,
      noCard: Math.max(0, enrolledN - draft - issued),
    };
  });

  const scoreNote = unassignedNotes.rows.map(
    (r) => `${String(r.class_name)} · ${String(r.subject_name)} (${Number(r.n)})`,
  );

  let teachers: Array<{
    accountId: string;
    name: string;
    registersKeyed: number;
    scoresKeyed: number;
  }> = [];
  if (view === 'teachers') {
    const teacherRows = await client.query(
      `SELECT a.id, a.display_name,
              COALESCE(reg.n, 0)::int AS registers_keyed,
              COALESCE(sc.n, 0)::int AS scores_keyed
       FROM school_accounts a
       JOIN account_roles r ON r.account_id = a.id AND r.role_id = 'teacher'
       LEFT JOIN (
         SELECT created_by, count(*)::int AS n
         FROM attendance_sessions
         WHERE academic_year_id = $1 AND session_date BETWEEN $2::date AND $3::date
         GROUP BY created_by
       ) reg ON reg.created_by = a.id
       LEFT JOIN (
         SELECT s.recorded_by, count(*)::int AS n
         FROM assessment_scores s
         JOIN assessment_definitions d ON d.id = s.assessment_id
         WHERE d.academic_term_id = $4
         GROUP BY s.recorded_by
       ) sc ON sc.recorded_by = a.id
       WHERE a.status = 'active'
       ORDER BY a.display_name ASC`,
      [scope.term.academicYearId, scope.term.startsOn, scope.asOf, scope.term.id],
    );
    teachers = teacherRows.rows.map((r) => ({
      accountId: String(r.id),
      name: String(r.display_name),
      registersKeyed: Number(r.registers_keyed),
      scoresKeyed: Number(r.scores_keyed),
    }));
    if (!scope.admin) {
      teachers = teachers.filter((t) => t.accountId === accountId);
    }
  }

  const teacherRoleCountRow = await client.query(
    `SELECT count(*)::int AS n FROM account_roles WHERE role_id = 'teacher'`,
  );
  const teacherRoleCount = Number(teacherRoleCountRow.rows[0]?.n ?? 0);

  const missingScoreRows = classIds.length
    ? await client.query(
        `SELECT a.id AS assessment_id, a.title, c.id AS class_group_id, c.name AS class_name,
                sub.name AS subject_name, s.id AS student_id, s.given_name, s.family_name,
                s.admission_number
         FROM assessment_definitions a
         JOIN class_subject_offerings o ON o.id = a.class_subject_offering_id
         JOIN subjects sub ON sub.id = o.subject_id
         JOIN class_groups c ON c.id = o.class_group_id
         JOIN student_enrolments e
           ON e.class_group_id = c.id AND e.status = 'enrolled' AND e.academic_year_id = $2
          AND e.started_on <= $4::date
          AND (e.ended_on IS NULL OR e.ended_on >= $5::date)
         JOIN student_profiles s ON s.id = e.student_id
         WHERE a.academic_term_id = $1 AND c.id = ANY($3::uuid[])
           AND EXISTS (
             SELECT 1 FROM teaching_assignments t
             WHERE t.class_subject_offering_id = o.id AND t.status = 'active'
           )
           AND NOT EXISTS (
             SELECT 1 FROM assessment_scores sc
             WHERE sc.assessment_id = a.id AND sc.student_id = e.student_id
           )
         ORDER BY c.name ASC, sub.name ASC, a.title ASC, s.family_name ASC, s.given_name ASC
         LIMIT 800`,
        [
          scope.term.id,
          scope.term.academicYearId,
          classIds,
          scope.term.endsOn,
          scope.term.startsOn,
        ],
      )
    : { rows: [] as Array<Record<string, unknown>> };

  const byAssessment = new Map<
    string,
    {
      assessmentId: string;
      title: string;
      classId: string;
      className: string;
      subjectName: string;
      missing: Array<{ studentId: string; name: string; admissionNumber: string }>;
    }
  >();
  for (const row of missingScoreRows.rows) {
    const id = String(row.assessment_id);
    let pack = byAssessment.get(id);
    if (!pack) {
      pack = {
        assessmentId: id,
        title: String(row.title),
        classId: String(row.class_group_id),
        className: String(row.class_name),
        subjectName: String(row.subject_name),
        missing: [],
      };
      byAssessment.set(id, pack);
    }
    pack.missing.push({
      studentId: String(row.student_id),
      name: `${String(row.given_name)} ${String(row.family_name)}`.trim(),
      admissionNumber: String(row.admission_number),
    });
  }
  const incompleteScores = [...byAssessment.values()].map((pack) => ({
    assessmentId: pack.assessmentId,
    title: pack.title,
    classId: pack.classId,
    className: pack.className,
    subjectName: pack.subjectName,
    missingCount: pack.missing.length,
    missingStudents: pack.missing.slice(0, 8),
    truncated: pack.missing.length > 8,
    href: `/app/assessments/${pack.assessmentId}`,
  }));

  const missingCardRows = classIds.length
    ? await client.query(
        `SELECT e.student_id, e.class_group_id, c.name AS class_name,
                s.given_name, s.family_name, s.admission_number
         FROM student_enrolments e
         JOIN class_groups c ON c.id = e.class_group_id
         JOIN student_profiles s ON s.id = e.student_id
         WHERE e.academic_year_id = $1 AND e.status = 'enrolled'
           AND e.class_group_id = ANY($2::uuid[])
           AND e.started_on <= $3::date
           AND (e.ended_on IS NULL OR e.ended_on >= $4::date)
           AND NOT EXISTS (
             SELECT 1 FROM report_cards rc
             WHERE rc.student_id = e.student_id AND rc.academic_term_id = $5
           )
         ORDER BY c.name ASC, s.family_name ASC, s.given_name ASC
         LIMIT 200`,
        [
          scope.term.academicYearId,
          classIds,
          scope.term.endsOn,
          scope.term.startsOn,
          scope.term.id,
        ],
      )
    : { rows: [] as Array<Record<string, unknown>> };
  const incompleteReportCards = missingCardRows.rows.map((r) => ({
    studentId: String(r.student_id),
    classId: String(r.class_group_id),
    className: String(r.class_name),
    name: `${String(r.given_name)} ${String(r.family_name)}`.trim(),
    admissionNumber: String(r.admission_number),
    missing: 'No report card for this term (draft or issued).',
    href: `/app/report-cards/${String(r.class_group_id)}`,
  }));

  const entered = [...scoreBy.values()].reduce((n, s) => n + s.entered, 0);
  const expected = [...scoreBy.values()].reduce((n, s) => n + s.expected, 0);
  const registersTaken = registers.reduce((n, r) => n + r.registersTaken, 0);
  const registerExpected = registers.length * scope.schoolDays.length;
  const missingRegisterDays = missingRegisters.reduce((n, r) => n + r.days, 0);
  const cardsDraft = reportRows.reduce((n, r) => n + r.draft, 0);
  const cardsIssued = reportRows.reduce((n, r) => n + r.issued, 0);
  const cardsNone = reportRows.reduce((n, r) => n + r.noCard, 0);
  const cardsEnrolled = registers.reduce((n, r) => n + r.students, 0);
  const scoreClasses = scope.classes.map((c) => {
    const s = scoreBy.get(c.id) ?? { expected: 0, entered: 0 };
    return {
      classId: c.id,
      className: c.name,
      entered: s.entered,
      expected: s.expected,
      missing: s.expected - s.entered,
    };
  });

  const includeRegisters = category === 'all' || category === 'registers';
  const includeScores = category === 'all' || category === 'scores';
  const includeCards = category === 'all' || category === 'report_cards';

  return {
    policyId: RECORDING_COMPLETENESS_POLICY,
    metricDefinitions: RECORDING_METRIC_DEFINITIONS,
    category,
    term: {
      id: scope.term.id,
      name: scope.term.name,
      yearName: scope.yearName,
      startsOn: scope.term.startsOn,
      endsOn: scope.term.endsOn,
      asOf: scope.asOf,
      schoolDayCount: scope.schoolDays.length,
    },
    admin: scope.admin,
    needsAttention: [
      missingForm.length
        ? {
            kind: 'form_teacher' as const,
            title: `${missingForm.length} class${missingForm.length === 1 ? '' : 'es'} ${missingForm.length === 1 ? 'has' : 'have'} students but no form teacher, so no teacher can take the daily register.`,
            classes: missingForm.map((c) => c.name),
            href: '/app/assignments',
          }
        : null,
      missingTeach.length
        ? {
            kind: 'subject_teacher' as const,
            title: `${missingTeach.length} class${missingTeach.length === 1 ? '' : 'es'} ${missingTeach.length === 1 ? 'has' : 'have'} students but no subject teacher assigned this term, so no teacher can enter scores.`,
            classes: missingTeach.map((c) => c.name),
            href: '/app/assignments',
          }
        : null,
    ].filter((row) => row !== null),
    registers,
    registersTaken,
    registerExpected,
    missingRegisterDays,
    missingRegisters: includeRegisters ? missingRegisters : [],
    scores: { entered, expected, missing: expected - entered, notes: scoreNote },
    scoreClasses: includeScores ? scoreClasses : [],
    incompleteScores: includeScores ? incompleteScores : [],
    reportCards: reportRows,
    incompleteReportCards: includeCards ? incompleteReportCards : [],
    incompleteScoresTruncated: missingScoreRows.rows.length === 800,
    incompleteReportCardsTruncated: missingCardRows.rows.length === 200,
    totalsAgree: recordingTotalsAgree({
      registerExpected,
      registersTaken,
      missingRegisterDays,
      scoresExpected: expected,
      scoresEntered: entered,
      scoresMissing: expected - entered,
      cardsEnrolled,
      cardsDraft,
      cardsIssued,
      cardsNone,
    }),
    teachers,
    teacherRoleCount,
  };
}

export async function performanceAcademic(
  client: PoolClient,
  accountId: string,
  academicTermId: string,
) {
  const scope = await loadTermScope(client, accountId, academicTermId);
  const classIds = scope.classes.map((c) => c.id);
  if (classIds.length === 0) {
    return {
      term: scope.term.name,
      yearName: scope.yearName,
      startsOn: scope.term.startsOn,
      endsOn: scope.term.endsOn,
      releasedOnly: true,
      source: 'issued_report_cards',
      classes: [],
      subjects: [],
    };
  }
  const rows = await client.query(
    `SELECT rc.class_group_id, c.name AS class_name,
            avg(
              CASE
                WHEN (rc.payload->>'average') ~ '^[0-9]+(\\.[0-9]+)?$'
                THEN (rc.payload->>'average')::numeric
                ELSE NULL
              END
            ) AS avg_percent,
            count(*)::int AS issued
     FROM report_cards rc
     JOIN class_groups c ON c.id = rc.class_group_id
     WHERE rc.academic_term_id = $1 AND rc.status = 'issued'
       AND rc.class_group_id = ANY($2::uuid[])
     GROUP BY rc.class_group_id, c.name`,
    [scope.term.id, classIds],
  );
  const classes = rows.rows
    .map((r) => ({
      classId: String(r.class_group_id),
      className: String(r.class_name),
      issued: Number(r.issued),
      averagePercent: r.avg_percent == null ? null : Math.round(Number(r.avg_percent) * 100) / 100,
    }))
    .sort((a, b) => compareClassLadderNames(a.className, b.className));
  const subjects = await client.query(
    `SELECT elem->>'subjectName' AS subject_name,
            avg((elem->>'termPercent')::numeric) AS average_percent,
            count(*)::int AS cards
     FROM report_cards rc
     CROSS JOIN LATERAL jsonb_array_elements(
       CASE WHEN jsonb_typeof(rc.payload->'subjects') = 'array' THEN rc.payload->'subjects' ELSE '[]'::jsonb END
     ) elem
     WHERE rc.status = 'issued'
       AND rc.academic_term_id = $1
       AND rc.class_group_id = ANY($2::uuid[])
       AND (elem->>'termPercent') ~ '^[0-9]+(\\.[0-9]+)?$'
       AND coalesce(elem->>'subjectName', '') <> ''
     GROUP BY elem->>'subjectName'
     ORDER BY average_percent DESC NULLS LAST`,
    [scope.term.id, classIds],
  );
  return {
    term: scope.term.name,
    yearName: scope.yearName,
    startsOn: scope.term.startsOn,
    endsOn: scope.term.endsOn,
    releasedOnly: true,
    source: 'issued_report_cards',
    classes,
    subjects: subjects.rows.map((row) => ({
      subjectName: String(row.subject_name),
      averagePercent: Math.round(Number(row.average_percent) * 10) / 10,
      cards: Number(row.cards ?? 0),
    })),
  };
}

export async function performanceAttendance(
  client: PoolClient,
  accountId: string,
  academicTermId: string,
) {
  const scope = await loadTermScope(client, accountId, academicTermId);
  const weeks: string[] = [];
  for (const day of scope.schoolDays) {
    const monday = weekCommencingMonday(day);
    if (!weeks.includes(monday)) weeks.push(monday);
  }
  const classIds = scope.classes.map((c) => c.id);
  const weekMap = new Map<string, Set<string>>();
  if (classIds.length) {
    const ses = await client.query(
      `SELECT class_group_id, session_date FROM attendance_sessions
       WHERE academic_year_id = $1 AND class_group_id = ANY($2::uuid[])
         AND session_date BETWEEN $3::date AND $4::date`,
      [scope.term.academicYearId, classIds, scope.term.startsOn, scope.asOf],
    );
    for (const row of ses.rows) {
      const cid = String(row.class_group_id);
      const monday = weekCommencingMonday(isoDate(row.session_date as Date));
      const key = `${cid}:${monday}`;
      if (!weekMap.has(key)) weekMap.set(key, new Set());
      weekMap.get(key)!.add(isoDate(row.session_date as Date));
    }
  }

  const weekGrid = scope.classes.map((c) => ({
    classId: c.id,
    className: c.name,
    weeks: weeks.map((monday) => {
      const daysInWeek = scope.schoolDays.filter((d) => weekCommencingMonday(d) === monday).length;
      const taken = weekMap.get(`${c.id}:${monday}`)?.size ?? 0;
      const rate = daysInWeek === 0 ? null : taken / daysInWeek;
      return { monday, taken, schoolDays: daysInWeek, belowLine: rate != null && rate * 100 < scope.attendanceLinePercent };
    }),
  }));

  const rates = classIds.length
    ? await client.query(
        `SELECT ar.student_id, s.given_name, s.family_name, s.admission_number, e.class_group_id, c.name AS class_name,
                count(*)::int AS marked,
                count(*) FILTER (WHERE ar.status IN ('present','late','excused'))::int AS attended
         FROM attendance_records ar
         JOIN attendance_sessions ses ON ses.id = ar.session_id
         JOIN student_profiles s ON s.id = ar.student_id
         JOIN student_enrolments e ON e.id = ar.enrolment_id
         JOIN class_groups c ON c.id = e.class_group_id
         WHERE ses.academic_year_id = $1 AND ses.class_group_id = ANY($2::uuid[])
           AND ses.session_date BETWEEN $3::date AND $4::date
         GROUP BY ar.student_id, s.given_name, s.family_name, s.admission_number, e.class_group_id, c.name`,
        [scope.term.academicYearId, classIds, scope.term.startsOn, scope.asOf],
      )
    : { rows: [] as Array<Record<string, unknown>> };

  const mapStudentRate = (r: Record<string, unknown>) => {
    const marked = Number(r.marked);
    const attended = Number(r.attended);
    const percent = marked === 0 ? null : Math.round((attended / marked) * 1000) / 10;
    return {
      studentId: String(r.student_id),
      name: `${String(r.given_name)} ${String(r.family_name)}`.trim(),
      admissionNumber: String(r.admission_number),
      className: String(r.class_name),
      marked,
      attended,
      percent,
    };
  };
  const studentSummaries = rates.rows
    .map(mapStudentRate)
    .filter((r) => r.marked > 0)
    .sort((a, b) => (a.percent ?? 100) - (b.percent ?? 100))
    .slice(0, 500);
  const oftenAbsent = studentSummaries
    .filter((r) => r.percent != null && r.percent < scope.attendanceLinePercent)
    .slice(0, 200);

  const missing: Array<{ className: string; days: number; dates: string[] }> = [];
  for (const klass of scope.classes) {
    const taken = new Set<string>();
    for (const week of weeks) {
      const set = weekMap.get(`${klass.id}:${week}`);
      if (set) for (const d of set) taken.add(d);
    }
    const dates = scope.schoolDays.filter((d) => !taken.has(d));
    if (dates.length) {
      missing.push({ className: klass.name, days: dates.length, dates: dates.slice(0, 60) });
    }
  }

  return {
    term: {
      id: scope.term.id,
      name: scope.term.name,
      yearName: scope.yearName,
      startsOn: scope.term.startsOn,
      endsOn: scope.term.endsOn,
    },
    admin: scope.admin,
    attendanceLinePercent: scope.attendanceLinePercent,
    weeks,
    weekGrid,
    oftenAbsent,
    studentSummaries,
    missingRegisters: missing,
  };
}

export async function performanceEnrolment(
  client: PoolClient,
  accountId: string,
  academicTermId: string,
) {
  const scope = await loadTermScope(client, accountId, academicTermId);
  const previous = await client.query(
    `SELECT id, name, academic_year_id, starts_on, ends_on
     FROM academic_terms
     WHERE (starts_on, id) < ($1::date, $2::uuid)
     ORDER BY starts_on DESC, id DESC
     LIMIT 1`,
    [scope.term.startsOn, scope.term.id],
  );
  const classIds = scope.classes.map((c) => c.id);
  const current = classIds.length
    ? await client.query(
        `SELECT g.display_name AS level, count(*)::int AS n
         FROM student_enrolments e
         JOIN class_groups c ON c.id = e.class_group_id
         JOIN grade_levels g ON g.id = c.grade_level_id
         WHERE e.academic_year_id = $1 AND e.status = 'enrolled'
           AND e.class_group_id = ANY($2::uuid[])
           AND e.started_on <= $3::date
           AND (e.ended_on IS NULL OR e.ended_on >= $4::date)
         GROUP BY g.display_name, g.sequence_no
         ORDER BY g.sequence_no ASC`,
        [scope.term.academicYearId, classIds, scope.term.endsOn, scope.term.startsOn],
      )
    : { rows: [] as Array<{ level: string; n: number }> };

  let previousBy = new Map<string, number>();
  const levelNames = current.rows.map((r) => String(r.level));
  if (previous.rows[0] && classIds.length && levelNames.length) {
    const prevYear = String(previous.rows[0].academic_year_id);
    const prevStarts = isoDate(previous.rows[0].starts_on as Date);
    const prevEnds = isoDate(previous.rows[0].ends_on as Date);
    const prev = await client.query(
      `SELECT g.display_name AS level, count(*)::int AS n
       FROM student_enrolments e
       JOIN class_groups c ON c.id = e.class_group_id
       JOIN grade_levels g ON g.id = c.grade_level_id
       WHERE e.academic_year_id = $1 AND e.status = 'enrolled'
         AND e.started_on <= $2::date
         AND (e.ended_on IS NULL OR e.ended_on >= $3::date)
         AND g.display_name = ANY($4::text[])
       GROUP BY g.display_name`,
      [prevYear, prevEnds, prevStarts, levelNames],
    );
    previousBy = new Map(prev.rows.map((r) => [String(r.level), Number(r.n)]));
  }

  const levels = current.rows.map((r) => {
    const name = String(r.level);
    const thisTerm = Number(r.n);
    const prior = previous.rows[0] ? (previousBy.get(name) ?? 0) : null;
    return {
      level: name,
      thisTerm,
      previousTerm: prior,
      change: prior == null ? null : thisTerm - prior,
    };
  });
  const total = levels.reduce((n, r) => n + r.thisTerm, 0);
  return {
    term: {
      id: scope.term.id,
      name: scope.term.name,
      yearName: scope.yearName,
      startsOn: scope.term.startsOn,
      endsOn: scope.term.endsOn,
    },
    firstTerm: !previous.rows[0],
    previousTermName: previous.rows[0] ? String(previous.rows[0].name) : null,
    levels,
    total,
  };
}

function csvFromRows(headers: string[], rows: string[][]): string {
  const lines = [headers.map((h) => escapeCsvCell(h)).join(',')];
  for (const row of rows) lines.push(row.map((c) => escapeCsvCell(c)).join(','));
  return `${lines.join('\r\n')}\r\n`;
}

function excelFromRows(sheet: string, headers: string[], rows: string[][]): string {
  const cell = (v: string) =>
    `<Cell><Data ss:Type="String">${v
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')}</Data></Cell>`;
  const body = [
    `<Row>${headers.map((h) => cell(h)).join('')}</Row>`,
    ...rows.map((r) => `<Row>${r.map((c) => cell(c)).join('')}</Row>`),
  ].join('');
  return `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Worksheet ss:Name="${sheet.replace(/[^A-Za-z0-9 _-]/g, '').slice(0, 31) || 'Report'}">
<Table>${body}</Table>
</Worksheet>
</Workbook>`;
}

function pdfFromLines(title: string, lines: string[]): Buffer {
  const safe = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const content = [`BT /F1 12 Tf 50 780 Td (${safe(title)}) Tj 0 -18 Td /F1 9 Tf`];
  for (const line of lines.slice(0, 40)) {
    content.push(`0 -12 Td (${safe(line.slice(0, 110))}) Tj`);
  }
  content.push('ET');
  const stream = content.join('\n');
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
    `4 0 obj << /Length ${Buffer.byteLength(stream)} >> stream\n${stream}\nendstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
  ];
  let offset = 9;
  const xref = ['0000000000 65535 f '];
  const chunks = ['%PDF-1.4\n'];
  for (const obj of objects) {
    xref.push(`${String(offset).padStart(10, '0')} 00000 n `);
    chunks.push(`${obj}\n`);
    offset += Buffer.byteLength(`${obj}\n`);
  }
  const xrefStart = offset;
  chunks.push(`xref\n0 ${objects.length + 1}\n${xref.join('\n')}\n`);
  chunks.push(`trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`);
  return Buffer.from(chunks.join(''), 'utf8');
}

async function exportRows(
  client: PoolClient,
  accountId: string,
  tab: PerformanceTab,
  academicTermId: string,
): Promise<{ headers: string[]; rows: string[][]; filenameBase: string }> {
  if (tab === 'attendance') {
    const data = await performanceAttendance(client, accountId, academicTermId);
    const headers = ['Class', ...data.weeks.map((w) => `w/c ${w}`), 'School days missing'];
    const rows = data.weekGrid.map((g) => [
      g.className,
      ...g.weeks.map((w) => (w.schoolDays === 0 ? '—' : String(w.taken))),
      String(data.missingRegisters.find((m) => m.className === g.className)?.days ?? 0),
    ]);
    return { headers, rows, filenameBase: `attendance-${data.term.name}` };
  }
  if (tab === 'enrolment') {
    const data = await performanceEnrolment(client, accountId, academicTermId);
    return {
      headers: ['Level', 'This term', 'Previous term', 'Change'],
      rows: [
        ...data.levels.map((l) => [
          l.level,
          String(l.thisTerm),
          l.previousTerm == null ? '—' : String(l.previousTerm),
          l.change == null ? '—' : String(l.change),
        ]),
        ['All levels', String(data.total), '—', '—'],
      ],
      filenameBase: `enrolment-${data.term.name}`,
    };
  }
  if (tab === 'academic') {
    const data = await performanceAcademic(client, accountId, academicTermId);
    return {
      headers: ['Class', 'Issued cards', 'Average %'],
      rows: data.classes.map((c) => [
        c.className,
        String(c.issued),
        c.averagePercent == null ? '—' : String(c.averagePercent),
      ]),
      filenameBase: `academic-${data.term}`,
    };
  }
  const data = await performanceRecording(client, accountId, academicTermId, 'school');
  const scoresByClass = new Map(data.scoreClasses.map((s) => [s.className, s]));
  const cardsByClass = new Map(data.reportCards.map((c) => [c.className, c]));
  return {
    headers: [
      'Class',
      'Students',
      'Registers taken',
      'School days',
      'Missing register days',
      'Scores entered',
      'Scores expected',
      'Draft cards',
      'Issued cards',
      'No card',
      'Last register',
    ],
    rows: data.registers.map((r) => {
      const scores = scoresByClass.get(r.className);
      const cards = cardsByClass.get(r.className);
      return [
        r.className,
        String(r.students),
        String(r.registersTaken),
        String(r.schoolDays),
        String(r.schoolDays - r.registersTaken),
        String(scores?.entered ?? 0),
        String(scores?.expected ?? 0),
        String(cards?.draft ?? 0),
        String(cards?.issued ?? 0),
        String(cards?.noCard ?? 0),
        r.lastRegister ?? '—',
      ];
    }),
    filenameBase: `recording-${data.term.name}`,
  };
}

export async function exportPerformanceReport(
  client: PoolClient,
  accountId: string,
  input: { academicTermId: string; tab: PerformanceTab; format: PerformanceExportFormat },
): Promise<{ body: Buffer; contentType: string; filename: string }> {
  await requireViewer(client, accountId);
  const tab = input.tab;
  const format = input.format;
  if (!PERFORMANCE_TABS.includes(tab)) throw new TenantAccessError('VALIDATION_ERROR', 'unknown tab');
  if (!PERFORMANCE_EXPORT_FORMATS.includes(format)) {
    throw new TenantAccessError('VALIDATION_ERROR', 'format must be csv, excel or pdf');
  }
  const pack = await exportRows(client, accountId, tab, input.academicTermId);
  await client.query(
    `INSERT INTO performance_export_events (id, actor_account_id, tab, format, academic_term_id, row_count)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [newId(), accountId, tab, format, requireUuid(input.academicTermId, 'academicTermId'), pack.rows.length],
  );
  const safeBase = pack.filenameBase.replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 80);
  if (format === 'csv') {
    return {
      body: Buffer.from(csvFromRows(pack.headers, pack.rows), 'utf8'),
      contentType: 'text/csv; charset=utf-8',
      filename: `${safeBase}.csv`,
    };
  }
  if (format === 'excel') {
    return {
      body: Buffer.from(excelFromRows('Report', pack.headers, pack.rows), 'utf8'),
      contentType: 'application/vnd.ms-excel',
      filename: `${safeBase}.xls`,
    };
  }
  const lines = [
    pack.headers.join(' | '),
    ...pack.rows.map((r) => r.join(' | ')),
  ];
  return {
    body: pdfFromLines(pack.filenameBase, lines),
    contentType: 'application/pdf',
    filename: `${safeBase}.pdf`,
  };
}
