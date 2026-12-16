/**
 * School-tenant dashboard aggregates and directories (no cross-tenant access).
 */
import type { PoolClient } from 'pg';
import { loadHomeKpiMetrics } from './home-kpi-metrics.js';
import { canViewCalendar } from './calendar.js';
import { TenantAccessError } from './errors.js';
import { authorisedHomeworkClassIds } from './homework.js';
import { accountHasRole } from './school-setup.js';

export type SchoolAdminClassCollection = {
  className: string;
  invoicedKobo: number;
  collectedKobo: number;
};

export type SchoolAdminAttendanceWeek = {
  weekStart: string;
  sessions: number;
};

export type SchoolAdminBrief = {
  academicYearName: string | null;
  termName: string | null;
  academicYearId: string | null;
  academicTermId: string | null;
  enrolled: number;
  enrolledPrior: number | null;
  staffActive: number;
  classesActive: number;
  classesMarkedToday: number;
  studentsInvoicedThisTerm: number;
  attendanceLastMarked: string | null;
  paymentLastRecorded: string | null;
  invoicedKobo: number;
  collectedKobo: number;
  outstandingKobo: number;
  unpaidInvoiceCount: number;
  pendingInvites: number;
  classesMissingFormTeacher: number;
  byClass: SchoolAdminClassCollection[];
  attendanceWeeks: SchoolAdminAttendanceWeek[];
};

export type HomeMarkCounts = {
  present: number;
  late: number;
  absent: number;
  excused: number;
};

export type HomeWeek = HomeMarkCounts & { weekStart: string };

export type HomeBoard = {
  pupils: number;
  attendanceToday: HomeMarkCounts & { attendedPercent: number | null };
  homeworkDue: number;
  openBehaviourIncidents: number | null;
  behaviourConductPercent: number | null;
  onTrackPercent: number | null;
  achievingTargetPercent: number | null;
  attendanceLinePercent: number;
  attendanceTodayLabel: 'Excellent' | 'On Track' | 'Needs attention' | null;
  weeks: HomeWeek[];
  previousTermName: string | null;
  previousTermWeeks: HomeWeek[];
  classes: Array<{ className: string; levelName: string | null; enrolled: number; issuedAverage: number | null }>;
  subjects: Array<{ subjectName: string; averagePercent: number; cards: number }>;
  events: Array<{ title: string; eventDate: string }>;
};

export type SchoolAdminOverview = {
  studentsActive: number;
  studentsTotal: number;
  staffActive: number;
  applicationsOpen: number;
  attendanceSessionsToday: number;
  invoicesIssued: number;
  invoicesOutstandingKobo: number;
  announcementsPublished: number;
  schoolAccounts: number;
  brief: SchoolAdminBrief;
  home: HomeBoard;
};

/** Share of marks that count as attending. Excused is included. Absent is not. No reason is used. */
export function attendedShare(counts: HomeMarkCounts): number | null {
  const marked = counts.present + counts.late + counts.absent + counts.excused;
  if (marked <= 0) return null;
  return Math.round(((counts.present + counts.late + counts.excused) / marked) * 1000) / 10;
}

function isoDate(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  if (d instanceof Date) {
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  if (typeof d === 'string') {
    const trimmed = d.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) return isoDate(parsed);
    return null;
  }
  return null;
}

function mondayOf(d: Date): Date {
  const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = next.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  next.setUTCDate(next.getUTCDate() + diff);
  return next;
}

export async function getSchoolAdminOverview(client: PoolClient): Promise<SchoolAdminOverview> {
  // Sequential on one PoolClient (pg deprecates concurrent query on same client).
  const students = await client.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE status = 'active')::int AS active
     FROM student_profiles`,
  );
  const staff = await client.query(
    `SELECT count(*)::int AS active FROM staff_profiles WHERE employment_status = 'active'`,
  );
  const apps = await client.query(
    `SELECT count(*)::int AS c FROM admission_applications
     WHERE status IN ('received','under_review','offered','accepted')`,
  );
  const attendance = await client.query(
    `SELECT count(*)::int AS c FROM attendance_sessions
     WHERE session_date = (CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Lagos')::date`,
  );
  const invoices = await client.query(
    `SELECT count(*)::int AS issued,
            coalesce(sum(greatest(0,
              i.total_kobo
              - coalesce((
                  SELECT sum(a.amount_kobo)::bigint
                  FROM payment_allocations a
                  JOIN fee_payments p ON p.id = a.payment_id
                  WHERE a.invoice_id = i.id AND p.status = 'posted'
                ), 0)
              + coalesce((
                  SELECT sum(r.amount_kobo)::bigint
                  FROM payment_refunds r
                  JOIN fee_payments p ON p.id = r.payment_id
                  WHERE r.invoice_id = i.id AND r.status = 'recorded' AND p.status = 'posted'
                ), 0)
            )), 0)::bigint AS outstanding
     FROM student_invoices i
     WHERE i.status = 'issued'`,
  );
  const announcements = await client.query(
    `SELECT count(*)::int AS c FROM announcements WHERE status = 'published'`,
  );
  const accounts = await client.query(`SELECT count(*)::int AS c FROM school_accounts`);

  const term = await client.query(
    `SELECT t.id AS term_id, t.name AS term_name, y.id AS year_id, y.name AS year_name, y.starts_on
     FROM academic_terms t
     JOIN academic_years y ON y.id = t.academic_year_id
     WHERE CURRENT_DATE BETWEEN t.starts_on AND t.ends_on
     ORDER BY t.starts_on DESC
     LIMIT 1`,
  );
  const termId = term.rows[0] ? String(term.rows[0].term_id) : null;
  const yearId = term.rows[0] ? String(term.rows[0].year_id) : null;

  const enrolled = yearId
    ? await client.query(
        `SELECT count(*)::int AS c FROM student_enrolments WHERE status = 'enrolled' AND academic_year_id = $1`,
        [yearId],
      )
    : await client.query(
        `SELECT count(*)::int AS c FROM student_enrolments WHERE status = 'enrolled'`,
      );

  let enrolledPrior: number | null = null;
  if (yearId && term.rows[0]?.starts_on) {
    const priorYear = await client.query(
      `SELECT id FROM academic_years WHERE starts_on < $1 ORDER BY starts_on DESC LIMIT 1`,
      [term.rows[0].starts_on],
    );
    if (priorYear.rows[0]) {
      const prior = await client.query(
        `SELECT count(*)::int AS c FROM student_enrolments WHERE status = 'enrolled' AND academic_year_id = $1`,
        [String(priorYear.rows[0].id)],
      );
      enrolledPrior = Number(prior.rows[0]?.c ?? 0);
    }
  }

  const classes = await client.query(`SELECT count(*)::int AS c FROM class_groups`);
  const markedToday = await client.query(
    `SELECT count(DISTINCT class_group_id)::int AS c FROM attendance_sessions
     WHERE session_date = (CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Lagos')::date`,
  );
  const lastMarked = await client.query(
    `SELECT max(session_date) AS d FROM attendance_sessions`,
  );
  const lastPaid = await client.query(
    `SELECT max(paid_on) AS d FROM fee_payments WHERE status = 'posted'`,
  );
  const pendingInvites = await client.query(
    `SELECT count(*)::int AS c FROM staff_invitations WHERE used_at IS NULL AND expires_at > now()`,
  );
  const missingForm = yearId
    ? await client.query(
        `SELECT count(*)::int AS c FROM class_groups c
         WHERE NOT EXISTS (
           SELECT 1 FROM form_teacher_assignments f
           WHERE f.class_group_id = c.id AND f.status = 'active' AND f.academic_year_id = $1
         )`,
        [yearId],
      )
    : await client.query(
        `SELECT count(*)::int AS c FROM class_groups c
         WHERE NOT EXISTS (
           SELECT 1 FROM form_teacher_assignments f
           WHERE f.class_group_id = c.id AND f.status = 'active'
         )`,
      );

  const feeScope = termId
    ? await client.query(
        `SELECT
            COALESCE(SUM(i.total_kobo), 0)::bigint AS invoiced,
            COUNT(*)::int AS issued,
            COUNT(DISTINCT i.student_id)::int AS students
         FROM student_invoices i
         WHERE i.status = 'issued' AND i.academic_term_id = $1`,
        [termId],
      )
    : await client.query(
        `SELECT
            COALESCE(SUM(i.total_kobo), 0)::bigint AS invoiced,
            COUNT(*)::int AS issued,
            COUNT(DISTINCT i.student_id)::int AS students
         FROM student_invoices i
         WHERE i.status = 'issued'`,
      );
  const collectedScope = termId
    ? await client.query(
        `SELECT COALESCE(SUM(a.amount_kobo), 0)::bigint AS collected
         FROM payment_allocations a
         JOIN fee_payments p ON p.id = a.payment_id
         JOIN student_invoices i ON i.id = a.invoice_id
         WHERE p.status = 'posted' AND i.status = 'issued' AND i.academic_term_id = $1`,
        [termId],
      )
    : await client.query(
        `SELECT COALESCE(SUM(a.amount_kobo), 0)::bigint AS collected
         FROM payment_allocations a
         JOIN fee_payments p ON p.id = a.payment_id
         JOIN student_invoices i ON i.id = a.invoice_id
         WHERE p.status = 'posted' AND i.status = 'issued'`,
      );
  const unpaidScope = termId
    ? await client.query(
        `SELECT count(*)::int AS c FROM student_invoices i
         WHERE i.status = 'issued' AND i.academic_term_id = $1
           AND i.total_kobo > COALESCE((
             SELECT SUM(a.amount_kobo) FROM payment_allocations a
             JOIN fee_payments p ON p.id = a.payment_id
             WHERE a.invoice_id = i.id AND p.status = 'posted'
           ), 0)`,
        [termId],
      )
    : await client.query(
        `SELECT count(*)::int AS c FROM student_invoices i
         WHERE i.status = 'issued'
           AND i.total_kobo > COALESCE((
             SELECT SUM(a.amount_kobo) FROM payment_allocations a
             JOIN fee_payments p ON p.id = a.payment_id
             WHERE a.invoice_id = i.id AND p.status = 'posted'
           ), 0)`,
      );

  const invoicedKobo = Number(feeScope.rows[0]?.invoiced ?? 0);
  const collectedKobo = Math.min(invoicedKobo, Number(collectedScope.rows[0]?.collected ?? 0));
  const outstandingKobo = Math.max(0, invoicedKobo - collectedKobo);

  const byClassRows = termId
    ? await client.query(
        `SELECT cg.name AS class_name,
                COALESCE(SUM(i.total_kobo), 0)::bigint AS invoiced,
                COALESCE(SUM((
                  SELECT COALESCE(SUM(a.amount_kobo), 0)
                  FROM payment_allocations a
                  JOIN fee_payments p ON p.id = a.payment_id
                  WHERE a.invoice_id = i.id AND p.status = 'posted'
                )), 0)::bigint AS collected
         FROM student_invoices i
         JOIN class_groups cg ON cg.id = i.class_group_id
         WHERE i.status = 'issued' AND i.academic_term_id = $1
         GROUP BY cg.name
         ORDER BY cg.name`,
        [termId],
      )
    : { rows: [] as Array<Record<string, unknown>> };

  const weekStart = mondayOf(new Date());
  const weeks: SchoolAdminAttendanceWeek[] = [];
  for (let i = 7; i >= 0; i -= 1) {
    const start = new Date(weekStart);
    start.setUTCDate(start.getUTCDate() - i * 7);
    weeks.push({ weekStart: isoDate(start) ?? '', sessions: 0 });
  }
  const weekFrom = weeks[0]?.weekStart;
  if (weekFrom) {
    const weekCounts = await client.query(
      `SELECT date_trunc('week', session_date)::date AS week_start, count(*)::int AS c
       FROM attendance_sessions
       WHERE session_date >= $1::date
       GROUP BY 1`,
      [weekFrom],
    );
    const byWeek = new Map(
      weekCounts.rows.map((r) => [isoDate(r.week_start as Date | string) ?? '', Number(r.c ?? 0)]),
    );
    for (const w of weeks) {
      w.sessions = byWeek.get(w.weekStart) ?? 0;
    }
  }

  const staffActive = Number(staff.rows[0]?.active ?? 0);
  const classesActive = Number(classes.rows[0]?.c ?? 0);

  return {
    studentsTotal: Number(students.rows[0]?.total ?? 0),
    studentsActive: Number(students.rows[0]?.active ?? 0),
    staffActive,
    applicationsOpen: Number(apps.rows[0]?.c ?? 0),
    attendanceSessionsToday: Number(attendance.rows[0]?.c ?? 0),
    invoicesIssued: Number(invoices.rows[0]?.issued ?? 0),
    invoicesOutstandingKobo: Number(invoices.rows[0]?.outstanding ?? 0),
    announcementsPublished: Number(announcements.rows[0]?.c ?? 0),
    schoolAccounts: Number(accounts.rows[0]?.c ?? 0),
    brief: {
      academicYearName: term.rows[0] ? String(term.rows[0].year_name) : null,
      termName: term.rows[0] ? String(term.rows[0].term_name) : null,
      academicYearId: yearId,
      academicTermId: termId,
      enrolled: Number(enrolled.rows[0]?.c ?? 0),
      enrolledPrior,
      staffActive,
      classesActive,
      classesMarkedToday: Number(markedToday.rows[0]?.c ?? 0),
      studentsInvoicedThisTerm: Number(feeScope.rows[0]?.students ?? 0),
      attendanceLastMarked: isoDate(lastMarked.rows[0]?.d as Date | string | null),
      paymentLastRecorded: isoDate(lastPaid.rows[0]?.d as Date | string | null),
      invoicedKobo,
      collectedKobo,
      outstandingKobo,
      unpaidInvoiceCount: Number(unpaidScope.rows[0]?.c ?? 0),
      pendingInvites: Number(pendingInvites.rows[0]?.c ?? 0),
      classesMissingFormTeacher: Number(missingForm.rows[0]?.c ?? 0),
      byClass: byClassRows.rows.map((r) => ({
        className: String(r.class_name),
        invoicedKobo: Number(r.invoiced ?? 0),
        collectedKobo: Math.min(Number(r.invoiced ?? 0), Number(r.collected ?? 0)),
      })),
      attendanceWeeks: weeks,
    },
    home: await loadHomeBoard(client, {
      classIds: null,
      homeworkClassIds: null,
      behaviourAccountId: null,
      includeEvents: true,
      yearId,
    }),
  };
}

function emptyMarks(): HomeMarkCounts {
  return { present: 0, late: 0, absent: 0, excused: 0 };
}

function asMarks(row: Record<string, unknown> | undefined): HomeMarkCounts {
  return {
    present: Number(row?.present ?? 0),
    late: Number(row?.late ?? 0),
    absent: Number(row?.absent ?? 0),
    excused: Number(row?.excused ?? 0),
  };
}

async function markTotals(
  client: PoolClient,
  classIds: string[] | null,
  from: string,
  to: string,
): Promise<Map<string, HomeMarkCounts>> {
  const rows = await client.query(
    `SELECT date_trunc('week', s.session_date)::date AS week_start,
            count(*) FILTER (WHERE r.status = 'present')::int AS present,
            count(*) FILTER (WHERE r.status = 'late')::int AS late,
            count(*) FILTER (WHERE r.status = 'absent')::int AS absent,
            count(*) FILTER (WHERE r.status = 'excused')::int AS excused
     FROM attendance_records r
     JOIN attendance_sessions s ON s.id = r.session_id
     WHERE s.session_date BETWEEN $2::date AND $3::date
       AND ($1::uuid[] IS NULL OR s.class_group_id = ANY($1::uuid[]))
     GROUP BY 1`,
    [classIds, from, to],
  );
  return new Map(
    rows.rows.map((row) => [isoDate(row.week_start as Date | string) ?? '', asMarks(row)]),
  );
}

function fillWeeks(starts: string[], found: Map<string, HomeMarkCounts>): HomeWeek[] {
  return starts.map((weekStart) => ({ weekStart, ...(found.get(weekStart) ?? emptyMarks()) }));
}

export async function loadHomeBoard(
  client: PoolClient,
  input: {
    classIds: string[] | null;
    homeworkClassIds: string[] | null;
    behaviourAccountId: string | null;
    includeEvents: boolean;
    yearId: string | null;
  },
): Promise<HomeBoard> {
  const todayRow = await client.query(
    `SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Lagos')::date AS today`,
  );
  const today = isoDate(todayRow.rows[0]?.today as Date | string) ?? '1970-01-01';
  const thisMonday = mondayOf(new Date(`${today}T00:00:00Z`));
  const weekStarts: string[] = [];
  for (let i = 4; i >= 0; i -= 1) {
    const start = new Date(thisMonday);
    start.setUTCDate(start.getUTCDate() - i * 7);
    weekStarts.push(isoDate(start) ?? today);
  }
  const todayMarks = await client.query(
    `SELECT count(*) FILTER (WHERE r.status = 'present')::int AS present,
            count(*) FILTER (WHERE r.status = 'late')::int AS late,
            count(*) FILTER (WHERE r.status = 'absent')::int AS absent,
            count(*) FILTER (WHERE r.status = 'excused')::int AS excused
     FROM attendance_records r
     JOIN attendance_sessions s ON s.id = r.session_id
     WHERE s.session_date = $2::date
       AND ($1::uuid[] IS NULL OR s.class_group_id = ANY($1::uuid[]))`,
    [input.classIds, today],
  );
  const attendanceToday = asMarks(todayMarks.rows[0]);
  const weeks = fillWeeks(
    weekStarts,
    await markTotals(client, input.classIds, weekStarts[0] ?? today, today),
  );

  const currentTerm = await client.query(
    `SELECT id, name, starts_on FROM academic_terms
     WHERE $1::date BETWEEN starts_on AND ends_on
     ORDER BY starts_on DESC LIMIT 1`,
    [today],
  );
  let previousTermName: string | null = null;
  let previousTermWeeks: HomeWeek[] = [];
  if (currentTerm.rows[0]) {
    const prior = await client.query(
      `SELECT name, starts_on, ends_on FROM academic_terms
       WHERE ends_on < $1::date
       ORDER BY ends_on DESC LIMIT 1`,
      [currentTerm.rows[0].starts_on],
    );
    if (prior.rows[0]) {
      previousTermName = String(prior.rows[0].name);
      const end = isoDate(prior.rows[0].ends_on as Date | string) ?? today;
      const endMonday = mondayOf(new Date(`${end}T00:00:00Z`));
      const priorStarts: string[] = [];
      for (let i = 4; i >= 0; i -= 1) {
        const start = new Date(endMonday);
        start.setUTCDate(start.getUTCDate() - i * 7);
        const iso = isoDate(start) ?? end;
        const termStart = isoDate(prior.rows[0].starts_on as Date | string) ?? iso;
        if (iso >= termStart) priorStarts.push(iso);
      }
      if (priorStarts.length > 0) {
        previousTermWeeks = fillWeeks(
          priorStarts,
          await markTotals(client, input.classIds, priorStarts[0] ?? end, end),
        );
      }
    }
  }

  const pupils = await client.query(
    `SELECT count(*)::int AS c FROM student_enrolments
     WHERE status = 'enrolled'
       AND ($1::uuid IS NULL OR academic_year_id = $1)
       AND ($2::uuid[] IS NULL OR class_group_id = ANY($2::uuid[]))`,
    [input.yearId, input.classIds],
  );
  const homework = await client.query(
    `SELECT count(*)::int AS c FROM homework_tasks
     WHERE published_at IS NOT NULL
       AND due_on >= $2::date
       AND due_on < $2::date + 7
       AND ($1::uuid[] IS NULL OR class_group_id = ANY($1::uuid[]))`,
    [input.homeworkClassIds, today],
  );
  const behaviour = input.behaviourAccountId
    ? await client.query(
        `SELECT count(*)::int AS c FROM behaviour_incidents
         WHERE status = 'open' AND (created_by = $1 OR assigned_to = $1)`,
        [input.behaviourAccountId],
      )
    : await client.query(`SELECT count(*)::int AS c FROM behaviour_incidents WHERE status = 'open'`);

  const classRows = await client.query(
    `SELECT c.name AS class_name, g.display_name AS level_name,
            count(e.id) FILTER (WHERE e.status = 'enrolled')::int AS enrolled
     FROM class_groups c
     LEFT JOIN grade_levels g ON g.id = c.grade_level_id
     LEFT JOIN student_enrolments e
       ON e.class_group_id = c.id
      AND ($1::uuid IS NULL OR e.academic_year_id = $1)
     WHERE ($2::uuid[] IS NULL OR c.id = ANY($2::uuid[]))
     GROUP BY c.name, g.display_name, g.sequence_no
     HAVING count(e.id) FILTER (WHERE e.status = 'enrolled') > 0
     ORDER BY COALESCE(g.sequence_no, 2147483647), c.name
     LIMIT 16`,
    [input.yearId, input.classIds],
  );
  const averages = await client.query(
    `SELECT c.name AS class_name,
            avg(
              CASE
                WHEN (rc.payload->>'average') ~ '^[0-9]+(\\.[0-9]+)?$'
                THEN (rc.payload->>'average')::numeric
                ELSE NULL
              END
            ) AS average_percent
     FROM report_cards rc
     JOIN class_groups c ON c.id = rc.class_group_id
     WHERE rc.status = 'issued'
       AND ($1::uuid IS NULL OR rc.academic_year_id = $1)
       AND ($2::uuid[] IS NULL OR rc.class_group_id = ANY($2::uuid[]))
     GROUP BY c.name`,
    [input.yearId, input.classIds],
  );
  const averageByClass = new Map(
    averages.rows.map((row) => [
      String(row.class_name),
      row.average_percent == null ? null : Math.round(Number(row.average_percent) * 10) / 10,
    ]),
  );
  const subjects = await client.query(
    `SELECT elem->>'subjectName' AS subject_name,
            avg((elem->>'termPercent')::numeric) AS average_percent,
            count(*)::int AS cards
     FROM report_cards rc
     CROSS JOIN LATERAL jsonb_array_elements(
       CASE WHEN jsonb_typeof(rc.payload->'subjects') = 'array' THEN rc.payload->'subjects' ELSE '[]'::jsonb END
     ) elem
     WHERE rc.status = 'issued'
       AND ($1::uuid IS NULL OR rc.academic_year_id = $1)
       AND ($2::uuid[] IS NULL OR rc.class_group_id = ANY($2::uuid[]))
       AND (elem->>'termPercent') ~ '^[0-9]+(\\.[0-9]+)?$'
       AND coalesce(elem->>'subjectName', '') <> ''
     GROUP BY elem->>'subjectName'
     ORDER BY average_percent DESC NULLS LAST
     LIMIT 8`,
    [input.yearId, input.classIds],
  );
  const events = input.includeEvents
    ? await client.query(
        `SELECT title, event_date FROM calendar_events
         WHERE COALESCE(ends_on, event_date) >= $1::date
         ORDER BY event_date ASC
         LIMIT 5`,
        [today],
      )
    : { rows: [] as Array<Record<string, unknown>> };

  const attendedPercent = attendedShare(attendanceToday);
  const kpis = await loadHomeKpiMetrics(client, {
    yearId: input.yearId,
    classIds: input.classIds,
    attendedPercentToday: attendedPercent,
  });
  const showBehaviourScore = input.behaviourAccountId == null;

  return {
    pupils: Number(pupils.rows[0]?.c ?? 0),
    attendanceToday: { ...attendanceToday, attendedPercent },
    homeworkDue: Number(homework.rows[0]?.c ?? 0),
    openBehaviourIncidents: Number(behaviour.rows[0]?.c ?? 0),
    behaviourConductPercent: showBehaviourScore ? kpis.behaviourConductPercent : null,
    onTrackPercent: kpis.onTrackPercent,
    achievingTargetPercent: kpis.achievingTargetPercent,
    attendanceLinePercent: kpis.attendanceLinePercent,
    attendanceTodayLabel: kpis.attendanceTodayLabel,
    weeks,
    previousTermName,
    previousTermWeeks,
    classes: classRows.rows.map((row) => ({
      className: String(row.class_name),
      levelName: row.level_name == null ? null : String(row.level_name),
      enrolled: Number(row.enrolled ?? 0),
      issuedAverage: averageByClass.get(String(row.class_name)) ?? null,
    })),
    subjects: subjects.rows.map((row) => ({
      subjectName: String(row.subject_name),
      averagePercent: Math.round(Number(row.average_percent) * 10) / 10,
      cards: Number(row.cards ?? 0),
    })),
    events: events.rows.map((row) => ({
      title: String(row.title),
      eventDate: isoDate(row.event_date as Date | string) ?? '',
    })),
  };
}

export type TeacherDashboardContext = {
  staffProfileId: string | null;
  teachingAssignmentCount: number;
  formClassAssignments: Array<{
    id: string;
    classGroupId: string;
    className: string;
    academicYearId: string;
    academicYearName: string;
    status: string;
  }>;
  home: HomeBoard;
};

export async function getTeacherDashboardContext(
  client: PoolClient,
  accountId: string,
): Promise<TeacherDashboardContext> {
  const staff = await client.query(
    `SELECT id FROM staff_profiles WHERE account_id = $1 LIMIT 1`,
    [accountId],
  );
  if (!staff.rowCount) {
    const admin = await accountHasRole(client, accountId, 'school_admin');
    return {
      staffProfileId: null,
      teachingAssignmentCount: 0,
      formClassAssignments: [],
      home: await loadHomeBoard(client, {
        classIds: admin ? null : [],
        homeworkClassIds: admin ? null : [],
        behaviourAccountId: admin ? null : accountId,
        includeEvents: await canViewCalendar(client, accountId),
        yearId: null,
      }),
    };
  }
  const staffId = String(staff.rows[0]!.id);
  const teaching = await client.query(
    `SELECT count(*)::int AS c FROM teaching_assignments
     WHERE staff_profile_id = $1 AND status = 'active'`,
    [staffId],
  );
  const form = await client.query(
    `SELECT f.id, f.class_group_id, f.academic_year_id, f.status,
            coalesce(c.name, f.class_group_id::text) AS class_name,
            coalesce(y.name, f.academic_year_id::text) AS year_name
     FROM form_teacher_assignments f
     LEFT JOIN class_groups c ON c.id = f.class_group_id
     LEFT JOIN grade_levels g ON g.id = c.grade_level_id
     LEFT JOIN academic_years y ON y.id = f.academic_year_id
     WHERE f.staff_profile_id = $1 AND f.status = 'active'
     ORDER BY COALESCE(g.sequence_no, 2147483647) ASC, class_name`,
    [staffId],
  );
  const formClassAssignments = form.rows.map((r) => ({
    id: String(r.id),
    classGroupId: String(r.class_group_id),
    className: String(r.class_name),
    academicYearId: String(r.academic_year_id),
    academicYearName: String(r.year_name),
    status: String(r.status),
  }));
  const admin = await accountHasRole(client, accountId, 'school_admin');
  const homeworkScope = admin
    ? { classIds: null as string[] | null }
    : await authorisedHomeworkClassIds(client, accountId);
  return {
    staffProfileId: staffId,
    teachingAssignmentCount: Number(teaching.rows[0]?.c ?? 0),
    formClassAssignments,
    home: await loadHomeBoard(client, {
      classIds: admin ? null : formClassAssignments.map((row) => row.classGroupId),
      homeworkClassIds: homeworkScope.classIds,
      behaviourAccountId: admin ? null : accountId,
      includeEvents: await canViewCalendar(client, accountId),
      yearId: formClassAssignments[0]?.academicYearId ?? null,
    }),
  };
}

export type GuardianDirectoryRow = {
  id: string;
  givenName: string;
  familyName: string;
  email: string | null;
  phone: string | null;
  verificationState: string;
  linkedStudentCount: number;
};

function mapGuardianDirectoryRow(r: Record<string, unknown>): GuardianDirectoryRow {
  return {
    id: String(r.id),
    givenName: String(r.given_name),
    familyName: String(r.family_name),
    email: r.email == null ? null : String(r.email),
    phone: r.phone == null ? null : String(r.phone),
    verificationState: String(r.verification_state),
    linkedStudentCount: Number(r.linked ?? 0),
  };
}

export async function listGuardianDirectory(
  client: PoolClient,
  input: {
    limit?: number | undefined;
    offset?: number | undefined;
    q?: string | undefined;
  } = {},
): Promise<{ rows: GuardianDirectoryRow[]; total: number }> {
  const limit = Math.min(Math.max(1, input.limit ?? 25), 100);
  const offset = Math.max(0, input.offset ?? 0);
  const q = String(input.q ?? '').trim().toLowerCase();
  const params: unknown[] = [];
  let where = '';
  if (q) {
    params.push(`%${q}%`);
    where = `WHERE lower(g.given_name) LIKE $1 OR lower(g.family_name) LIKE $1 OR lower(coalesce(g.email,'')) LIKE $1`;
  }
  const count = await client.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM guardians g ${where}`,
    params,
  );
  params.push(limit, offset);
  const result = await client.query(
    `SELECT g.id, g.given_name, g.family_name, g.email, g.phone, g.verification_state,
            (SELECT count(*)::int FROM student_guardian_links l WHERE l.guardian_id = g.id) AS linked
     FROM guardians g
     ${where}
     ORDER BY g.family_name, g.given_name
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return {
    total: Number(count.rows[0]?.n ?? 0),
    rows: result.rows.map((r) => mapGuardianDirectoryRow(r as Record<string, unknown>)),
  };
}

export type GuardianDirectoryDetail = GuardianDirectoryRow & {
  accountId: string | null;
  linkedStudents: Array<{
    studentId: string;
    admissionNumber: string;
    givenName: string;
    familyName: string;
  }>;
};

export async function getGuardianDirectoryDetail(
  client: PoolClient,
  guardianId: string,
): Promise<GuardianDirectoryDetail> {
  const found = await client.query(
    `SELECT g.id, g.given_name, g.family_name, g.email, g.phone, g.verification_state, g.account_id,
            (SELECT count(*)::int FROM student_guardian_links l WHERE l.guardian_id = g.id) AS linked
     FROM guardians g
     WHERE g.id = $1`,
    [guardianId],
  );
  if (!found.rows[0]) throw new TenantAccessError('GUARDIAN_NOT_FOUND', 'Guardian not found');
  const students = await client.query(
    `SELECT s.id, s.admission_number, s.given_name, s.family_name
     FROM student_guardian_links l
     JOIN student_profiles s ON s.id = l.student_id
     WHERE l.guardian_id = $1
     ORDER BY s.family_name, s.given_name`,
    [guardianId],
  );
  const row = found.rows[0] as Record<string, unknown>;
  return {
    ...mapGuardianDirectoryRow(row),
    accountId: row.account_id == null ? null : String(row.account_id),
    linkedStudents: students.rows.map((s) => ({
      studentId: String(s.id),
      admissionNumber: String(s.admission_number),
      givenName: String(s.given_name),
      familyName: String(s.family_name),
    })),
  };
}

export type SchoolAccountDirectoryRow = {
  id: string;
  email: string;
  displayName: string;
  status: string;
  mfaEnabled: boolean;
  roles: string[];
  createdAt: string;
};

export async function listSchoolAccountsDirectory(
  client: PoolClient,
  actorAccountId: string,
): Promise<SchoolAccountDirectoryRow[]> {
  const allowed = await accountHasRole(client, actorAccountId, 'school_admin');
  if (!allowed) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
  }
  const result = await client.query(
    `SELECT a.id, a.email_normalized, a.display_name, a.status, a.mfa_enabled, a.created_at,
            coalesce(
              (SELECT array_agg(ar.role_id ORDER BY ar.role_id)
               FROM account_roles ar WHERE ar.account_id = a.id),
              '{}'::text[]
            ) AS roles
     FROM school_accounts a
     ORDER BY a.created_at ASC
     LIMIT 200`,
  );
  return result.rows.map((r) => ({
    id: String(r.id),
    email: String(r.email_normalized),
    displayName: String(r.display_name ?? ''),
    status: String(r.status),
    mfaEnabled: Boolean(r.mfa_enabled),
    roles: Array.isArray(r.roles) ? r.roles.map(String) : [],
    createdAt: new Date(r.created_at as string | Date).toISOString(),
  }));
}

/** Pure helper for nav: form-teacher menu only when assignment is active. */
export function teacherHasActiveFormClass(
  context: Pick<TeacherDashboardContext, 'formClassAssignments'>,
): boolean {
  return context.formClassAssignments.some((a) => a.status === 'active');
}
