import type { PoolClient } from 'pg';
import { assertCanManageClassRegister } from './assignments.js';
import { accountHasRole } from './school-setup.js';
import { TenantAccessError } from './errors.js';
import { attendedShare, type HomeMarkCounts } from './school-dashboard.js';
import { attendanceCalendarToday, listSubjectPeriodOfferings } from './attendance.js';
import { listActiveFormTeacherClassIds } from './assignments.js';

const MAX_RANGE_DAYS = 366;

function requireDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new TenantAccessError('ATTENDANCE_DATE_INVALID', 'date must be YYYY-MM-DD');
  }
  return value;
}

function daysBetweenInclusive(from: string, to: string): number {
  const a = new Date(`${from}T12:00:00Z`).getTime();
  const b = new Date(`${to}T12:00:00Z`).getTime();
  return Math.floor((b - a) / 86_400_000) + 1;
}

function weekMonday(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  const day = d.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}

function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

export type TrendGranularity = 'day' | 'week' | 'month';

async function scopedClassGroupIds(
  client: PoolClient,
  accountId: string,
  classGroupId?: string,
): Promise<string[]> {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  if (classGroupId) {
    if (!admin) await assertClassAnalyticsScope(client, accountId, classGroupId);
    return [classGroupId];
  }
  if (admin) {
    const rows = await client.query(`SELECT id FROM class_groups ORDER BY name ASC`);
    return rows.rows.map((r) => String(r.id));
  }
  return await listActiveFormTeacherClassIds(client, accountId);
}

export type AttendanceCountRow = HomeMarkCounts & { marked: number; attendedPercent: number | null };

function countsFromRow(row: {
  present: number;
  late: number;
  absent: number;
  excused: number;
}): AttendanceCountRow {
  const present = Number(row.present);
  const late = Number(row.late);
  const absent = Number(row.absent);
  const excused = Number(row.excused);
  const marked = present + late + absent + excused;
  const attendedPercent = attendedShare({ present, late, absent, excused });
  return { present, late, absent, excused, marked, attendedPercent };
}

async function assertClassAnalyticsScope(
  client: PoolClient,
  accountId: string,
  classGroupId: string,
): Promise<void> {
  await assertCanManageClassRegister(client, accountId, classGroupId, attendanceCalendarToday());
}

export async function attendanceRegisterSummary(
  client: PoolClient,
  accountId: string,
  classGroupId: string,
  fromRaw: string,
  toRaw: string,
) {
  const from = requireDate(fromRaw);
  const to = requireDate(toRaw);
  if (from > to) throw new TenantAccessError('ATTENDANCE_DATE_INVALID', 'from must be on or before to');
  if (daysBetweenInclusive(from, to) > MAX_RANGE_DAYS) {
    throw new TenantAccessError('ATTENDANCE_DATE_INVALID', `range cannot exceed ${MAX_RANGE_DAYS} days`);
  }
  await assertClassAnalyticsScope(client, accountId, classGroupId);

  const totals = await client.query(
    `SELECT count(*) FILTER (WHERE r.status = 'present')::int AS present,
            count(*) FILTER (WHERE r.status = 'late')::int AS late,
            count(*) FILTER (WHERE r.status = 'absent')::int AS absent,
            count(*) FILTER (WHERE r.status = 'excused')::int AS excused,
            count(DISTINCT s.session_date)::int AS register_days
     FROM attendance_sessions s
     JOIN attendance_records r ON r.session_id = s.id
     WHERE s.class_group_id = $1
       AND s.session_date >= $2::date AND s.session_date <= $3::date`,
    [classGroupId, from, to],
  );
  const row = totals.rows[0] ?? { present: 0, late: 0, absent: 0, excused: 0, register_days: 0 };
  return {
    from,
    to,
    classGroupId,
    registerDays: Number(row.register_days),
    ...countsFromRow(row),
    note: 'Counts only saved marks. Days without a register are omitted from registerDays, not counted as zero attendance.',
  };
}

export async function attendanceRegisterTrends(
  client: PoolClient,
  accountId: string,
  classGroupId: string,
  fromRaw: string,
  toRaw: string,
  granularity: TrendGranularity,
) {
  const from = requireDate(fromRaw);
  const to = requireDate(toRaw);
  if (from > to) throw new TenantAccessError('ATTENDANCE_DATE_INVALID', 'from must be on or before to');
  if (daysBetweenInclusive(from, to) > MAX_RANGE_DAYS) {
    throw new TenantAccessError('ATTENDANCE_DATE_INVALID', `range cannot exceed ${MAX_RANGE_DAYS} days`);
  }
  await assertClassAnalyticsScope(client, accountId, classGroupId);

  const daily = await client.query(
    `SELECT s.session_date::text AS session_date,
            count(*) FILTER (WHERE r.status = 'present')::int AS present,
            count(*) FILTER (WHERE r.status = 'late')::int AS late,
            count(*) FILTER (WHERE r.status = 'absent')::int AS absent,
            count(*) FILTER (WHERE r.status = 'excused')::int AS excused
     FROM attendance_sessions s
     JOIN attendance_records r ON r.session_id = s.id
     WHERE s.class_group_id = $1
       AND s.session_date >= $2::date AND s.session_date <= $3::date
     GROUP BY s.session_date
     ORDER BY s.session_date ASC`,
    [classGroupId, from, to],
  );

  if (granularity === 'day') {
    return {
      granularity,
      points: daily.rows.map((r) => ({
        period: String(r.session_date),
        ...countsFromRow(r),
      })),
      note: 'Each point is one saved register day. Days without a register are omitted.',
    };
  }

  const bucketKey = granularity === 'month' ? monthKey : weekMonday;
  const byBucket = new Map<string, HomeMarkCounts>();
  for (const r of daily.rows) {
    const key = bucketKey(String(r.session_date));
    const cur = byBucket.get(key) ?? { present: 0, late: 0, absent: 0, excused: 0 };
    cur.present += Number(r.present);
    cur.late += Number(r.late);
    cur.absent += Number(r.absent);
    cur.excused += Number(r.excused);
    byBucket.set(key, cur);
  }
  const points = [...byBucket.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, c]) => ({ period, ...countsFromRow(c) }));

  return {
    granularity,
    points,
    note:
      granularity === 'week'
        ? 'Week buckets start Monday (UTC). Only days with saved registers contribute marks.'
        : 'Calendar months (UTC). Only days with saved registers contribute marks.',
  };
}

/** School- or teacher-scoped trend across all in-scope classes (daily class register). */
export async function attendanceSchoolTrends(
  client: PoolClient,
  accountId: string,
  fromRaw: string,
  toRaw: string,
  granularity: TrendGranularity,
) {
  const from = requireDate(fromRaw);
  const to = requireDate(toRaw);
  if (from > to) throw new TenantAccessError('ATTENDANCE_DATE_INVALID', 'from must be on or before to');
  if (daysBetweenInclusive(from, to) > MAX_RANGE_DAYS) {
    throw new TenantAccessError('ATTENDANCE_DATE_INVALID', `range cannot exceed ${MAX_RANGE_DAYS} days`);
  }
  const classIds = await scopedClassGroupIds(client, accountId);
  if (classIds.length === 0) {
    return { granularity, points: [] as Array<{ period: string } & AttendanceCountRow>, classCount: 0 };
  }
  const daily = await client.query(
    `SELECT s.session_date::text AS session_date,
            count(*) FILTER (WHERE r.status = 'present')::int AS present,
            count(*) FILTER (WHERE r.status = 'late')::int AS late,
            count(*) FILTER (WHERE r.status = 'absent')::int AS absent,
            count(*) FILTER (WHERE r.status = 'excused')::int AS excused
     FROM attendance_sessions s
     JOIN attendance_records r ON r.session_id = s.id
     WHERE s.class_group_id = ANY($1::uuid[])
       AND s.session_date >= $2::date AND s.session_date <= $3::date
     GROUP BY s.session_date
     ORDER BY s.session_date ASC`,
    [classIds, from, to],
  );
  if (granularity === 'day') {
    return {
      granularity,
      classCount: classIds.length,
      points: daily.rows.map((r) => ({ period: String(r.session_date), ...countsFromRow(r) })),
      note: 'All in-scope classes combined. Days without any saved register are omitted.',
      denominator: 'Attending % = (present + late + excused) / all saved marks in range.',
    };
  }
  const bucketKey = granularity === 'month' ? monthKey : weekMonday;
  const byBucket = new Map<string, HomeMarkCounts>();
  for (const r of daily.rows) {
    const key = bucketKey(String(r.session_date));
    const cur = byBucket.get(key) ?? { present: 0, late: 0, absent: 0, excused: 0 };
    cur.present += Number(r.present);
    cur.late += Number(r.late);
    cur.absent += Number(r.absent);
    cur.excused += Number(r.excused);
    byBucket.set(key, cur);
  }
  return {
    granularity,
    classCount: classIds.length,
    points: [...byBucket.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([period, c]) => ({ period, ...countsFromRow(c) })),
    note: 'All in-scope classes combined.',
    denominator: 'Attending % = (present + late + excused) / all saved marks in bucket.',
  };
}

/** Weekday profile (Mon–Sun) for in-scope classes — useful for “which weekdays are weakest”. */
export async function attendanceWeekdayProfile(
  client: PoolClient,
  accountId: string,
  fromRaw: string,
  toRaw: string,
) {
  const from = requireDate(fromRaw);
  const to = requireDate(toRaw);
  if (from > to) throw new TenantAccessError('ATTENDANCE_DATE_INVALID', 'from must be on or before to');
  const classIds = await scopedClassGroupIds(client, accountId);
  if (classIds.length === 0) {
    return { from, to, weekdays: [] as Array<{ weekday: number; label: string } & AttendanceCountRow> };
  }
  const rows = await client.query(
    `SELECT extract(isodow from s.session_date)::int AS weekday,
            count(*) FILTER (WHERE r.status = 'present')::int AS present,
            count(*) FILTER (WHERE r.status = 'late')::int AS late,
            count(*) FILTER (WHERE r.status = 'absent')::int AS absent,
            count(*) FILTER (WHERE r.status = 'excused')::int AS excused
     FROM attendance_sessions s
     JOIN attendance_records r ON r.session_id = s.id
     WHERE s.class_group_id = ANY($1::uuid[])
       AND s.session_date >= $2::date AND s.session_date <= $3::date
     GROUP BY weekday
     ORDER BY weekday ASC`,
    [classIds, from, to],
  );
  const labels = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  return {
    from,
    to,
    weekdays: rows.rows.map((r) => ({
      weekday: Number(r.weekday),
      label: labels[Number(r.weekday) - 1] ?? `Day ${r.weekday}`,
      ...countsFromRow(r),
    })),
    note: 'Marks grouped by calendar weekday (ISO). Only saved register marks count.',
  };
}

/** Per-class attending share for comparison within the caller’s scope. */
export async function attendanceClassComparisons(
  client: PoolClient,
  accountId: string,
  fromRaw: string,
  toRaw: string,
) {
  const from = requireDate(fromRaw);
  const to = requireDate(toRaw);
  if (from > to) throw new TenantAccessError('ATTENDANCE_DATE_INVALID', 'from must be on or before to');
  const classIds = await scopedClassGroupIds(client, accountId);
  if (classIds.length === 0) return { from, to, rows: [] as Array<Record<string, unknown>> };
  const rows = await client.query(
    `SELECT c.id AS class_id,
            c.name AS class_name,
            count(DISTINCT s.session_date)::int AS register_days,
            count(*) FILTER (WHERE r.status = 'present')::int AS present,
            count(*) FILTER (WHERE r.status = 'late')::int AS late,
            count(*) FILTER (WHERE r.status = 'absent')::int AS absent,
            count(*) FILTER (WHERE r.status = 'excused')::int AS excused
     FROM attendance_sessions s
     JOIN attendance_records r ON r.session_id = s.id
     JOIN class_groups c ON c.id = s.class_group_id
     WHERE s.class_group_id = ANY($1::uuid[])
       AND s.session_date >= $2::date AND s.session_date <= $3::date
     GROUP BY c.id, c.name
     ORDER BY c.name ASC`,
    [classIds, from, to],
  );
  return {
    from,
    to,
    rows: rows.rows.map((r) => {
      const counts = countsFromRow({
        present: Number(r.present),
        late: Number(r.late),
        absent: Number(r.absent),
        excused: Number(r.excused),
      });
      return {
        classGroupId: String(r.class_id),
        className: String(r.class_name),
        registerDays: Number(r.register_days),
        ...counts,
      };
    }),
    note: 'Per-class daily register marks only. Days without a register reduce registerDays but do not count as zero attendance marks.',
  };
}

export async function attendanceBySubjectPeriod(
  client: PoolClient,
  accountId: string,
  fromRaw: string,
  toRaw: string,
  classGroupId?: string,
) {
  const from = requireDate(fromRaw);
  const to = requireDate(toRaw);
  if (from > to) throw new TenantAccessError('ATTENDANCE_DATE_INVALID', 'from must be on or before to');
  if (daysBetweenInclusive(from, to) > MAX_RANGE_DAYS) {
    throw new TenantAccessError('ATTENDANCE_DATE_INVALID', `range cannot exceed ${MAX_RANGE_DAYS} days`);
  }

  const settings = await client.query(
    `SELECT subject_period_attendance FROM performance_settings WHERE id = 1`,
  );
  const enabled = Boolean(settings.rows[0]?.subject_period_attendance);
  if (!enabled) {
    return {
      enabled: false,
      from,
      to,
      rows: [] as Array<{
        offeringId: string;
        subjectName: string;
        className: string;
        registerDays: number;
        marked: number;
        attendedPercent: number | null;
      }>,
      note: 'Subject-period attendance is off in school settings. Enable it under Reports performance settings.',
    };
  }

  const admin = await accountHasRole(client, accountId, 'school_admin');
  let offeringFilter: string[] | null = null;
  if (!admin) {
    const payload = await listSubjectPeriodOfferings(client, accountId);
    offeringFilter = payload.offerings.map((o) => o.offeringId);
    if (offeringFilter.length === 0) {
      return { enabled: true, from, to, rows: [] };
    }
  }

  const params: unknown[] = [from, to];
  const where = [`sas.session_date >= $1::date`, `sas.session_date <= $2::date`];
  if (classGroupId) {
    params.push(classGroupId);
    where.push(`sas.class_group_id = $${params.length}`);
    if (!admin) {
      await assertClassAnalyticsScope(client, accountId, classGroupId);
    }
  } else if (!admin) {
    const classIds = await listActiveFormTeacherClassIds(client, accountId);
    if (classIds.length === 0) return { enabled: true, from, to, rows: [] };
    params.push(classIds);
    where.push(`sas.class_group_id = ANY($${params.length}::uuid[])`);
  }
  if (offeringFilter) {
    params.push(offeringFilter);
    where.push(`sas.class_subject_offering_id = ANY($${params.length}::uuid[])`);
  }

  const rows = await client.query(
    `SELECT sas.class_subject_offering_id AS offering_id,
            sub.name AS subject_name,
            c.name AS class_name,
            count(DISTINCT sas.session_date)::int AS register_days,
            count(*) FILTER (WHERE sar.status = 'present')::int AS present,
            count(*) FILTER (WHERE sar.status = 'late')::int AS late,
            count(*) FILTER (WHERE sar.status = 'absent')::int AS absent,
            count(*) FILTER (WHERE sar.status = 'excused')::int AS excused
     FROM subject_attendance_sessions sas
     JOIN subject_attendance_records sar ON sar.session_id = sas.id
     JOIN class_subject_offerings o ON o.id = sas.class_subject_offering_id
     JOIN subjects sub ON sub.id = o.subject_id
     JOIN class_groups c ON c.id = sas.class_group_id
     WHERE ${where.join(' AND ')}
     GROUP BY sas.class_subject_offering_id, sub.name, c.name
     ORDER BY c.name ASC, sub.name ASC`,
    params,
  );

  return {
    enabled: true,
    from,
    to,
    rows: rows.rows.map((r) => {
      const counts = countsFromRow({
        present: Number(r.present),
        late: Number(r.late),
        absent: Number(r.absent),
        excused: Number(r.excused),
      });
      return {
        offeringId: String(r.offering_id),
        subjectName: String(r.subject_name),
        className: String(r.class_name),
        registerDays: Number(r.register_days),
        marked: counts.marked,
        attendedPercent: counts.attendedPercent,
      };
    }),
    source: 'subject_attendance_sessions',
    note: 'Subject-period marks only. Not inferred from the daily class register.',
  };
}