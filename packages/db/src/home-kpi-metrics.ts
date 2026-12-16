import type { PoolClient } from 'pg';

export type AttendanceKpiLabel = 'Excellent' | 'On Track' | 'Needs attention';

export type HomeKpiMetrics = {
  attendanceLinePercent: number;
  behaviourConductPercent: number | null;
  onTrackPercent: number | null;
  achievingTargetPercent: number | null;
  attendanceTodayLabel: AttendanceKpiLabel | null;
};

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Postgres date columns may arrive as JS Date; String(date) is not ISO-safe. */
function sqlDateIso(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  return null;
}

export function attendanceTodayLabel(
  attendedPercent: number | null,
  linePercent: number,
): AttendanceKpiLabel | null {
  if (attendedPercent == null) return null;
  if (attendedPercent >= linePercent + 5) return 'Excellent';
  if (attendedPercent >= linePercent) return 'On Track';
  return 'Needs attention';
}

/**
 * Owner-approved EX-02 / EX-03 (2026-12-02):
 * - Behaviour conduct % = share of enrolled pupils with no open behaviour incident.
 * - On track % = enrolled pupils whose term-to-date attendance >= attendance_line_percent.
 * - Achieving target % = enrolled pupils with issued report-card average >= attendance_line_percent.
 */
export async function loadHomeKpiMetrics(
  client: PoolClient,
  input: {
    yearId: string | null;
    classIds: string[] | null;
    attendedPercentToday: number | null;
  },
): Promise<HomeKpiMetrics> {
  const classIds = input.classIds ?? [];
  const settings = await client.query(
    `SELECT attendance_line_percent FROM performance_settings WHERE id = 1`,
  );
  const attendanceLinePercent = Number(settings.rows[0]?.attendance_line_percent ?? 90);

  const term = await client.query(
    `SELECT id, starts_on, ends_on FROM academic_terms
     WHERE CURRENT_DATE BETWEEN starts_on AND ends_on
     ORDER BY starts_on DESC LIMIT 1`,
  );
  const termStart = sqlDateIso(term.rows[0]?.starts_on);

  const behaviour = await client.query(
    `WITH enrolled AS (
       SELECT e.student_id
       FROM student_enrolments e
       WHERE e.status = 'enrolled'
         AND ($1::uuid IS NULL OR e.academic_year_id = $1)
         AND (COALESCE(cardinality($2::uuid[]), 0) = 0 OR e.class_group_id = ANY($2::uuid[]))
     )
     SELECT count(*)::int AS enrolled,
            count(*) FILTER (
              WHERE EXISTS (
                SELECT 1
                FROM behaviour_incident_students bis
                JOIN behaviour_incidents bi ON bi.id = bis.incident_id
                WHERE bis.student_id = enrolled.student_id
                  AND bi.status = 'open'
              )
            )::int AS with_open
     FROM enrolled`,
    [input.yearId, classIds],
  );
  const enrolled = Number(behaviour.rows[0]?.enrolled ?? 0);
  const withOpen = Number(behaviour.rows[0]?.with_open ?? 0);
  const behaviourConductPercent =
    enrolled > 0 ? round1((100 * (enrolled - withOpen)) / enrolled) : null;

  let onTrackPercent: number | null = null;
  if (enrolled > 0 && termStart) {
    const onTrack = await client.query(
      `WITH enrolled AS (
         SELECT e.student_id
         FROM student_enrolments e
         WHERE e.status = 'enrolled'
           AND ($1::uuid IS NULL OR e.academic_year_id = $1)
           AND (COALESCE(cardinality($2::uuid[]), 0) = 0 OR e.class_group_id = ANY($2::uuid[]))
       ),
       marks AS (
         SELECT r.student_id,
                count(*) FILTER (WHERE r.status IN ('present','late','excused'))::int AS attended,
                count(*)::int AS marked
         FROM attendance_records r
         JOIN attendance_sessions s ON s.id = r.session_id
         JOIN enrolled ON enrolled.student_id = r.student_id
         WHERE s.session_date >= $3::date
           AND s.session_date <= CURRENT_DATE
           AND (COALESCE(cardinality($2::uuid[]), 0) = 0 OR s.class_group_id = ANY($2::uuid[]))
         GROUP BY r.student_id
       )
       SELECT count(*) FILTER (
                WHERE marks.marked > 0
                  AND (100.0 * marks.attended / marks.marked) >= $4
              )::int AS on_track,
              count(*) FILTER (WHERE marks.marked > 0)::int AS with_marks
       FROM enrolled
       LEFT JOIN marks ON marks.student_id = enrolled.student_id`,
      [input.yearId, classIds, termStart, attendanceLinePercent],
    );
    const withMarks = Number(onTrack.rows[0]?.with_marks ?? 0);
    const onTrackCount = Number(onTrack.rows[0]?.on_track ?? 0);
    onTrackPercent = withMarks > 0 ? round1((100 * onTrackCount) / withMarks) : null;
  }

  let achievingTargetPercent: number | null = null;
  if (enrolled > 0) {
    const achieving = await client.query(
      `WITH enrolled AS (
         SELECT e.student_id
         FROM student_enrolments e
         WHERE e.status = 'enrolled'
           AND ($1::uuid IS NULL OR e.academic_year_id = $1)
           AND (COALESCE(cardinality($2::uuid[]), 0) = 0 OR e.class_group_id = ANY($2::uuid[]))
       ),
       latest AS (
         SELECT DISTINCT ON (rc.student_id)
                rc.student_id,
                CASE
                  WHEN (rc.payload->>'average') ~ '^[0-9]+(\\.[0-9]+)?$'
                  THEN (rc.payload->>'average')::numeric
                  ELSE NULL
                END AS average_percent
         FROM report_cards rc
         JOIN enrolled ON enrolled.student_id = rc.student_id
         WHERE rc.status = 'issued'
           AND ($1::uuid IS NULL OR rc.academic_year_id = $1)
         ORDER BY rc.student_id, rc.issued_at DESC NULLS LAST
       )
       SELECT count(*) FILTER (
                WHERE latest.average_percent IS NOT NULL
                  AND latest.average_percent >= $3
              )::int AS achieving,
              count(*) FILTER (WHERE latest.average_percent IS NOT NULL)::int AS with_cards
       FROM enrolled
       LEFT JOIN latest ON latest.student_id = enrolled.student_id`,
      [input.yearId, classIds, attendanceLinePercent],
    );
    const withCards = Number(achieving.rows[0]?.with_cards ?? 0);
    const achievingCount = Number(achieving.rows[0]?.achieving ?? 0);
    achievingTargetPercent = withCards > 0 ? round1((100 * achievingCount) / withCards) : null;
  }

  return {
    attendanceLinePercent,
    behaviourConductPercent,
    onTrackPercent,
    achievingTargetPercent,
    attendanceTodayLabel: attendanceTodayLabel(input.attendedPercentToday, attendanceLinePercent),
  };
}