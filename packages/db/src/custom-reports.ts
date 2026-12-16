import type { PoolClient } from 'pg';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';
import { TenantAccessError } from './errors.js';

export const CUSTOM_REPORT_TEMPLATES = ['attendance_enrolment'] as const;
export type CustomReportTemplate = (typeof CUSTOM_REPORT_TEMPLATES)[number];

/** Server allowlist EX-05 — no behaviour narrative or guardian PII beyond directory fields. */
export const CUSTOM_REPORT_FIELDS: Record<CustomReportTemplate, readonly string[]> = {
  attendance_enrolment: [
    'admissionNumber',
    'studentName',
    'className',
    'levelName',
    'termAttendancePercent',
    'present',
    'late',
    'absent',
    'excused',
    'issuedAverage',
  ],
};

export async function buildCustomReport(
  client: PoolClient,
  accountId: string,
  input: {
    template: CustomReportTemplate;
    fields: string[];
    academicYearId: string;
    classGroupId?: string | null;
  },
) {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  if (!admin) throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required for custom reports');

  const allowed = new Set(CUSTOM_REPORT_FIELDS[input.template]);
  const fields = input.fields.filter((f) => allowed.has(f));
  if (fields.length === 0) {
    throw new TenantAccessError('CUSTOM_REPORT_FIELDS', 'Select at least one allowed field');
  }

  const term = await client.query(
    `SELECT id, starts_on FROM academic_terms
     WHERE academic_year_id = $1
       AND CURRENT_DATE BETWEEN starts_on AND ends_on
     ORDER BY starts_on DESC LIMIT 1`,
    [input.academicYearId],
  );
  const termStart = term.rows[0]?.starts_on ? String(term.rows[0].starts_on).slice(0, 10) : null;

  const rows = await client.query(
    `SELECT sp.admission_number,
            sp.given_name,
            sp.family_name,
            c.name AS class_name,
            g.display_name AS level_name,
            coalesce(m.present, 0)::int AS present,
            coalesce(m.late, 0)::int AS late,
            coalesce(m.absent, 0)::int AS absent,
            coalesce(m.excused, 0)::int AS excused,
            CASE
              WHEN coalesce(m.marked, 0) > 0
              THEN round(100.0 * (coalesce(m.present,0)+coalesce(m.late,0)+coalesce(m.excused,0)) / m.marked, 1)
              ELSE NULL
            END AS term_attendance_percent,
            CASE
              WHEN (rc.payload->>'average') ~ '^[0-9]+(\\.[0-9]+)?$'
              THEN round((rc.payload->>'average')::numeric, 1)
              ELSE NULL
            END AS issued_average
     FROM student_enrolments e
     JOIN student_profiles sp ON sp.id = e.student_id
     JOIN class_groups c ON c.id = e.class_group_id
     LEFT JOIN grade_levels g ON g.id = c.grade_level_id
     LEFT JOIN LATERAL (
       SELECT count(*) FILTER (WHERE r.status = 'present')::int AS present,
              count(*) FILTER (WHERE r.status = 'late')::int AS late,
              count(*) FILTER (WHERE r.status = 'absent')::int AS absent,
              count(*) FILTER (WHERE r.status = 'excused')::int AS excused,
              count(*)::int AS marked
       FROM attendance_records r
       JOIN attendance_sessions s ON s.id = r.session_id
       WHERE r.student_id = e.student_id
         AND ($3::date IS NULL OR s.session_date >= $3::date)
         AND s.class_group_id = e.class_group_id
     ) m ON true
     LEFT JOIN LATERAL (
       SELECT rc.payload
       FROM report_cards rc
       WHERE rc.student_id = e.student_id
         AND rc.status = 'issued'
         AND rc.academic_year_id = $1
       ORDER BY rc.issued_at DESC NULLS LAST
       LIMIT 1
     ) rc ON true
     WHERE e.status = 'enrolled'
       AND e.academic_year_id = $1
       AND ($2::uuid IS NULL OR e.class_group_id = $2)
     ORDER BY c.name, sp.family_name, sp.given_name`,
    [input.academicYearId, input.classGroupId ?? null, termStart],
  );

  const fieldKey: Record<string, string> = {
    admissionNumber: 'admissionNumber',
    studentName: 'studentName',
    className: 'className',
    levelName: 'levelName',
    termAttendancePercent: 'termAttendancePercent',
    present: 'present',
    late: 'late',
    absent: 'absent',
    excused: 'excused',
    issuedAverage: 'issuedAverage',
  };

  const data = rows.rows.map((row) => {
    const base: Record<string, string | number | null> = {
      admissionNumber: String(row.admission_number),
      studentName: `${String(row.given_name)} ${String(row.family_name)}`.trim(),
      className: String(row.class_name),
      levelName: row.level_name == null ? null : String(row.level_name),
      termAttendancePercent: row.term_attendance_percent == null ? null : Number(row.term_attendance_percent),
      present: Number(row.present),
      late: Number(row.late),
      absent: Number(row.absent),
      excused: Number(row.excused),
      issuedAverage: row.issued_average == null ? null : Number(row.issued_average),
    };
    const picked: Record<string, string | number | null> = {};
    for (const f of fields) {
      const key = fieldKey[f] ?? f;
      picked[f] = base[key] ?? null;
    }
    return picked;
  });

  if (term.rows[0]) {
    await client.query(
      `INSERT INTO performance_export_events (id, actor_account_id, tab, format, academic_term_id, row_count)
       VALUES ($1, $2, 'enrolment', 'csv', $3, $4)`,
      [newId(), accountId, String(term.rows[0].id), data.length],
    );
  }

  return { template: input.template, fields, rowCount: data.length, rows: data };
}