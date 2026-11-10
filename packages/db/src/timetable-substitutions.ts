import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';
import { staffProfileForAccount } from './staff.js';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type TimetableSubstitutionStatus = 'active' | 'cancelled';

export type TimetableSubstitution = {
  id: string;
  slotId: string;
  onDate: string;
  weekday: number;
  coverStaffProfileId: string;
  coverTeacherName: string;
  coverRoomId: string | null;
  coverRoomName: string | null;
  reason: string | null;
  status: TimetableSubstitutionStatus;
  plannedStaffProfileId: string | null;
  plannedTeacherName: string | null;
  subjectName: string | null;
  className: string;
  classGroupId: string;
  campusId: string | null;
  bellPeriodId: string;
  bellPeriodName: string;
  timetableId: string;
  createdAt: string;
  cancelledAt: string | null;
};

/** Civil calendar date in Africa/Lagos (same convention as attendance registers). */
export function substitutionCalendarToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** ISO weekday 1=Monday … 7=Sunday for a YYYY-MM-DD civil date. */
export function substitutionWeekdayFromIsoDate(date: string): number {
  if (!ISO_DATE.test(date)) {
    throw new TenantAccessError('SUB_DATE_INVALID', 'date must be YYYY-MM-DD');
  }
  const [y, m, d] = date.split('-').map(Number);
  const utc = new Date(Date.UTC(y!, m! - 1, d!, 12, 0, 0));
  const sun0 = utc.getUTCDay();
  return sun0 === 0 ? 7 : sun0;
}

export function substitutionWeekDates(around: string): { from: string; to: string } {
  const weekday = substitutionWeekdayFromIsoDate(around);
  const [y, m, d] = around.split('-').map(Number);
  const start = new Date(Date.UTC(y!, m! - 1, d! - (weekday - 1)));
  const end = new Date(Date.UTC(y!, m! - 1, d! + (7 - weekday)));
  const iso = (dt: Date) => dt.toISOString().slice(0, 10);
  return { from: iso(start), to: iso(end) };
}

function requireUuid(value: string, field: string): string {
  if (!UUID_RE.test(value)) throw new TenantAccessError('VALIDATION_ERROR', `${field} is invalid`);
  return value;
}

function requireDate(value: string): string {
  if (!ISO_DATE.test(value)) {
    throw new TenantAccessError('SUB_DATE_INVALID', 'date must be YYYY-MM-DD');
  }
  return value;
}

function isoDate(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

const SELECT_SQL = `
  SELECT x.id, x.slot_id, x.on_date, x.cover_staff_profile_id, x.cover_room_id, x.reason, x.status,
         x.created_at, x.cancelled_at,
         s.weekday, s.bell_period_id, s.timetable_id, s.staff_profile_id AS planned_staff_id,
         trim(concat_ws(' ', cover.given_name, cover.family_name)) AS cover_name,
         trim(concat_ws(' ', planned.given_name, planned.family_name)) AS planned_name,
         rm.name AS cover_room_name,
         sub.name AS subject_name,
         c.name AS class_name, c.id AS class_group_id, c.campus_id,
         bp.name AS bell_period_name
  FROM timetable_substitutions x
  JOIN class_timetable_slots s ON s.id = x.slot_id
  JOIN class_timetables t ON t.id = s.timetable_id
  JOIN class_groups c ON c.id = t.class_group_id
  JOIN bell_periods bp ON bp.id = s.bell_period_id
  JOIN staff_profiles cover ON cover.id = x.cover_staff_profile_id
  LEFT JOIN staff_profiles planned ON planned.id = s.staff_profile_id
  LEFT JOIN teaching_rooms rm ON rm.id = x.cover_room_id
  LEFT JOIN subjects sub ON sub.id = s.subject_id
`;

function mapRow(r: Record<string, unknown>): TimetableSubstitution {
  return {
    id: String(r.id),
    slotId: String(r.slot_id),
    onDate: isoDate(r.on_date),
    weekday: Number(r.weekday),
    coverStaffProfileId: String(r.cover_staff_profile_id),
    coverTeacherName: String(r.cover_name ?? ''),
    coverRoomId: r.cover_room_id == null ? null : String(r.cover_room_id),
    coverRoomName: r.cover_room_name == null ? null : String(r.cover_room_name),
    reason: r.reason == null ? null : String(r.reason),
    status: r.status as TimetableSubstitutionStatus,
    plannedStaffProfileId: r.planned_staff_id == null ? null : String(r.planned_staff_id),
    plannedTeacherName: r.planned_name ? String(r.planned_name) : null,
    subjectName: r.subject_name == null ? null : String(r.subject_name),
    className: String(r.class_name),
    classGroupId: String(r.class_group_id),
    campusId: r.campus_id == null ? null : String(r.campus_id),
    bellPeriodId: String(r.bell_period_id),
    bellPeriodName: String(r.bell_period_name),
    timetableId: String(r.timetable_id),
    createdAt: new Date(String(r.created_at)).toISOString(),
    cancelledAt: r.cancelled_at ? new Date(String(r.cancelled_at)).toISOString() : null,
  };
}

async function loadOne(client: PoolClient, id: string): Promise<TimetableSubstitution> {
  const found = await client.query(`${SELECT_SQL} WHERE x.id = $1`, [id]);
  if (!found.rows[0]) throw new TenantAccessError('SUB_NOT_FOUND', 'substitution not found');
  return mapRow(found.rows[0] as Record<string, unknown>);
}

async function assertCoverFree(
  client: PoolClient,
  input: {
    date: string;
    weekday: number;
    bellPeriodId: string;
    coverStaffId: string;
    coverRoomId: string | null;
    slotId: string;
    exceptSubId?: string | null;
  },
): Promise<void> {
  const weeklyTeacher = await client.query(
    `SELECT c.name AS class_name
     FROM class_timetable_slots s
     JOIN class_timetables t ON t.id = s.timetable_id
     JOIN class_groups c ON c.id = t.class_group_id
     WHERE s.staff_profile_id = $1
       AND s.weekday = $2
       AND s.bell_period_id = $3
       AND s.id <> $4
       AND NOT EXISTS (
         SELECT 1 FROM timetable_substitutions x
         WHERE x.slot_id = s.id AND x.on_date = $5::date AND x.cancelled_at IS NULL
       )
     LIMIT 1`,
    [input.coverStaffId, input.weekday, input.bellPeriodId, input.slotId, input.date],
  );
  if (weeklyTeacher.rows[0]) {
    throw new TenantAccessError(
      'TIMETABLE_TEACHER_CLASH',
      `that teacher is already allocated in ${String(weeklyTeacher.rows[0].class_name)} at this period`,
    );
  }

  const coverBusy = await client.query(
    `SELECT c.name AS class_name
     FROM timetable_substitutions x
     JOIN class_timetable_slots s ON s.id = x.slot_id
     JOIN class_timetables t ON t.id = s.timetable_id
     JOIN class_groups c ON c.id = t.class_group_id
     WHERE x.cover_staff_profile_id = $1
       AND x.on_date = $2::date
       AND x.cancelled_at IS NULL
       AND s.bell_period_id = $3
       AND ($4::uuid IS NULL OR x.id <> $4)
     LIMIT 1`,
    [input.coverStaffId, input.date, input.bellPeriodId, input.exceptSubId ?? null],
  );
  if (coverBusy.rows[0]) {
    throw new TenantAccessError(
      'TIMETABLE_TEACHER_CLASH',
      `that teacher is already covering ${String(coverBusy.rows[0].class_name)} on this date and period`,
    );
  }

  if (!input.coverRoomId) return;

  const weeklyRoom = await client.query(
    `SELECT c.name AS class_name
     FROM class_timetable_slots s
     JOIN class_timetables t ON t.id = s.timetable_id
     JOIN class_groups c ON c.id = t.class_group_id
     WHERE s.room_id = $1
       AND s.weekday = $2
       AND s.bell_period_id = $3
       AND s.id <> $4
       AND NOT EXISTS (
         SELECT 1 FROM timetable_substitutions x
         WHERE x.slot_id = s.id AND x.on_date = $5::date AND x.cancelled_at IS NULL
           AND x.cover_room_id IS NOT NULL AND x.cover_room_id <> s.room_id
       )
     LIMIT 1`,
    [input.coverRoomId, input.weekday, input.bellPeriodId, input.slotId, input.date],
  );
  if (weeklyRoom.rows[0]) {
    throw new TenantAccessError(
      'TIMETABLE_ROOM_CLASH',
      `that room is already allocated in ${String(weeklyRoom.rows[0].class_name)} at this period`,
    );
  }

  const roomBusy = await client.query(
    `SELECT c.name AS class_name
     FROM timetable_substitutions x
     JOIN class_timetable_slots s ON s.id = x.slot_id
     JOIN class_timetables t ON t.id = s.timetable_id
     JOIN class_groups c ON c.id = t.class_group_id
     WHERE x.cover_room_id = $1
       AND x.on_date = $2::date
       AND x.cancelled_at IS NULL
       AND s.bell_period_id = $3
       AND ($4::uuid IS NULL OR x.id <> $4)
     LIMIT 1`,
    [input.coverRoomId, input.date, input.bellPeriodId, input.exceptSubId ?? null],
  );
  if (roomBusy.rows[0]) {
    throw new TenantAccessError(
      'TIMETABLE_ROOM_CLASH',
      `that room is already covering ${String(roomBusy.rows[0].class_name)} on this date and period`,
    );
  }
}

export async function listTimetableSubstitutions(
  client: PoolClient,
  accountId: string,
  filter?: { from?: string; to?: string; classGroupId?: string },
): Promise<TimetableSubstitution[]> {
  const isAdmin = await accountHasRole(client, accountId, 'school_admin');
  const staff = await staffProfileForAccount(client, accountId);
  if (!isAdmin && !staff) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin or teacher required');
  }
  if (!isAdmin) {
    const isTeacher = await accountHasRole(client, accountId, 'teacher');
    if (!isTeacher) {
      throw new TenantAccessError('ROLE_REQUIRED', 'school_admin or teacher required');
    }
  }

  const from = filter?.from ? requireDate(filter.from) : null;
  const to = filter?.to ? requireDate(filter.to) : null;
  const classGroupId = filter?.classGroupId?.trim() || null;
  if (classGroupId) requireUuid(classGroupId, 'classGroupId');

  const params: unknown[] = [];
  const where: string[] = [];
  if (from) {
    params.push(from);
    where.push(`x.on_date >= $${params.length}::date`);
  }
  if (to) {
    params.push(to);
    where.push(`x.on_date <= $${params.length}::date`);
  }
  if (classGroupId) {
    params.push(classGroupId);
    where.push(`c.id = $${params.length}`);
  }
  if (!isAdmin && staff) {
    params.push(staff.id);
    where.push(
      `(s.staff_profile_id = $${params.length} OR x.cover_staff_profile_id = $${params.length})`,
    );
  }
  const sql = `${SELECT_SQL}
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY x.on_date DESC, bp.sort_order ASC, c.name ASC`;
  const rows = await client.query(sql, params);
  return rows.rows.map((r) => mapRow(r as Record<string, unknown>));
}

export async function createTimetableSubstitution(
  client: PoolClient,
  accountId: string,
  input: {
    slotId: string;
    onDate: string;
    coverStaffProfileId: string;
    coverRoomId?: string | null;
    reason?: string | null;
  },
): Promise<TimetableSubstitution> {
  const isAdmin = await accountHasRole(client, accountId, 'school_admin');
  if (!isAdmin) throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');

  const slotId = requireUuid(String(input.slotId ?? ''), 'slotId');
  const onDate = requireDate(String(input.onDate ?? ''));
  const coverStaffProfileId = requireUuid(
    String(input.coverStaffProfileId ?? ''),
    'coverStaffProfileId',
  );
  const coverRoomRaw = input.coverRoomId == null ? '' : String(input.coverRoomId).trim();
  const coverRoomId = coverRoomRaw ? requireUuid(coverRoomRaw, 'coverRoomId') : null;
  const reason = input.reason == null ? null : String(input.reason).trim().slice(0, 500) || null;
  const expectedWeekday = substitutionWeekdayFromIsoDate(onDate);

  await client.query('BEGIN');
  try {
    const slot = await client.query(
      `SELECT s.id, s.weekday, s.bell_period_id, s.staff_profile_id, s.room_id
       FROM class_timetable_slots s
       WHERE s.id = $1
       FOR UPDATE`,
      [slotId],
    );
    if (!slot.rows[0]) throw new TenantAccessError('SLOT_NOT_FOUND', 'timesheet slot not found');
    const weekday = Number(slot.rows[0].weekday);
    const bellPeriodId = String(slot.rows[0].bell_period_id);
    const plannedStaff = slot.rows[0].staff_profile_id
      ? String(slot.rows[0].staff_profile_id)
      : null;
    if (weekday !== expectedWeekday) {
      throw new TenantAccessError(
        'SUB_WEEKDAY_MISMATCH',
        'the date must fall on the same weekday as the lesson slot',
      );
    }
    if (plannedStaff && plannedStaff === coverStaffProfileId) {
      throw new TenantAccessError(
        'SUB_COVER_SAME',
        'the covering teacher must be different from the planned teacher',
      );
    }

    const cover = await client.query(`SELECT id FROM staff_profiles WHERE id = $1`, [
      coverStaffProfileId,
    ]);
    if (!cover.rows[0])
      throw new TenantAccessError('STAFF_NOT_FOUND', 'covering teacher not found');
    if (coverRoomId) {
      const room = await client.query(`SELECT id FROM teaching_rooms WHERE id = $1`, [coverRoomId]);
      if (!room.rows[0]) throw new TenantAccessError('ROOM_NOT_FOUND', 'room not found');
    }

    await assertCoverFree(client, {
      date: onDate,
      weekday,
      bellPeriodId,
      coverStaffId: coverStaffProfileId,
      coverRoomId,
      slotId,
    });

    const id = newId();
    try {
      await client.query(
        `INSERT INTO timetable_substitutions
           (id, slot_id, on_date, cover_staff_profile_id, cover_room_id, reason, status, created_by)
         VALUES ($1,$2,$3::date,$4,$5,$6,'active',$7)`,
        [id, slotId, onDate, coverStaffProfileId, coverRoomId, reason, accountId],
      );
    } catch (err) {
      if ((err as { code?: string }).code === '23505') {
        throw new TenantAccessError(
          'SUB_EXISTS',
          'an active substitution already exists for this lesson and date',
        );
      }
      throw err;
    }
    await client.query(
      `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
       VALUES ($1,$2,'timetable.substitution.create','timetable_substitution',$3,$4)`,
      [
        newId(),
        accountId,
        id,
        `Cover ${coverStaffProfileId} on ${onDate} for slot ${slotId} (planned ${plannedStaff ?? 'none'})`,
      ],
    );
    await client.query('COMMIT');
    return loadOne(client, id);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

export async function cancelTimetableSubstitution(
  client: PoolClient,
  accountId: string,
  substitutionId: string,
): Promise<TimetableSubstitution> {
  const isAdmin = await accountHasRole(client, accountId, 'school_admin');
  if (!isAdmin) throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
  const id = requireUuid(String(substitutionId ?? ''), 'substitutionId');

  await client.query('BEGIN');
  try {
    const existing = await client.query(
      `SELECT id, status, slot_id, on_date, cover_staff_profile_id
       FROM timetable_substitutions WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (!existing.rows[0]) throw new TenantAccessError('SUB_NOT_FOUND', 'substitution not found');
    if (String(existing.rows[0].status) === 'cancelled') {
      throw new TenantAccessError('SUB_ALREADY_CANCELLED', 'substitution is already cancelled');
    }
    await client.query(
      `UPDATE timetable_substitutions
       SET status = 'cancelled', cancelled_at = now(), cancelled_by = $2
       WHERE id = $1`,
      [id, accountId],
    );
    await client.query(
      `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
       VALUES ($1,$2,'timetable.substitution.cancel','timetable_substitution',$3,$4)`,
      [
        newId(),
        accountId,
        id,
        `Cancelled cover ${String(existing.rows[0].cover_staff_profile_id)} on ${isoDate(existing.rows[0].on_date)} slot ${String(existing.rows[0].slot_id)}`,
      ],
    );
    await client.query('COMMIT');
    return loadOne(client, id);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

/** Cover teacher for this class-subject offering on a civil date (subject-period attendance only). */
export async function accountCoversOfferingOnDate(
  client: PoolClient,
  accountId: string,
  offeringId: string,
  onDate: string,
): Promise<boolean> {
  const staff = await staffProfileForAccount(client, accountId);
  if (!staff || staff.employmentStatus !== 'active' || staff.accountStatus !== 'active') {
    return false;
  }
  const date = requireDate(onDate);
  const offering = requireUuid(offeringId, 'offeringId');
  const hit = await client.query(
    `SELECT 1
     FROM timetable_substitutions x
     JOIN class_timetable_slots s ON s.id = x.slot_id
     JOIN class_timetables t ON t.id = s.timetable_id
     JOIN class_subject_offerings o ON o.class_group_id = t.class_group_id
       AND o.subject_id = s.subject_id
     WHERE x.cover_staff_profile_id = $1
       AND o.id = $2
       AND x.on_date = $3::date
       AND x.status = 'active'
       AND x.cancelled_at IS NULL
     LIMIT 1`,
    [staff.id, offering, date],
  );
  return Boolean(hit.rows[0]);
}

export async function listCoveredOfferingIdsOnDate(
  client: PoolClient,
  accountId: string,
  onDate: string,
): Promise<string[]> {
  const staff = await staffProfileForAccount(client, accountId);
  if (!staff || staff.employmentStatus !== 'active' || staff.accountStatus !== 'active') {
    return [];
  }
  const date = requireDate(onDate);
  const rows = await client.query(
    `SELECT DISTINCT o.id
     FROM timetable_substitutions x
     JOIN class_timetable_slots s ON s.id = x.slot_id
     JOIN class_timetables t ON t.id = s.timetable_id
     JOIN class_subject_offerings o ON o.class_group_id = t.class_group_id
       AND o.subject_id = s.subject_id
     WHERE x.cover_staff_profile_id = $1
       AND x.on_date = $2::date
       AND x.status = 'active'
       AND x.cancelled_at IS NULL`,
    [staff.id, date],
  );
  return rows.rows.map((r) => String(r.id));
}

export async function activeSubstitutionsForClassWeek(
  client: PoolClient,
  classGroupId: string,
  from: string,
  to: string,
): Promise<TimetableSubstitution[]> {
  const rows = await client.query(
    `${SELECT_SQL}
     WHERE c.id = $1 AND x.on_date >= $2::date AND x.on_date <= $3::date
       AND x.cancelled_at IS NULL
     ORDER BY x.on_date ASC`,
    [classGroupId, requireDate(from), requireDate(to)],
  );
  return rows.rows.map((r) => mapRow(r as Record<string, unknown>));
}
