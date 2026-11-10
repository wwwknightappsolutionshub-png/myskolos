import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { listSubjects } from './academics.js';
import { listStaffProfiles } from './staff.js';

export type BellPeriodKind = 'lesson' | 'break' | 'assembly' | 'other';

export type BellPeriod = {
  id: string;
  sortOrder: number;
  name: string;
  kind: BellPeriodKind;
  startsAt: string;
  endsAt: string;
};

export type BellSchedule = {
  id: string;
  weekDays: number[];
  periods: BellPeriod[];
  updatedAt: string | null;
};

export type TeachingRoom = {
  id: string;
  name: string;
  code: string;
  capacity: number | null;
  active: boolean;
};

export type TimetableSlot = {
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

export type ClassTimetable = {
  id: string;
  classGroupId: string;
  academicYearId: string;
  termId: string | null;
  status: 'draft' | 'published';
  slots: TimetableSlot[];
};

const KINDS = new Set<BellPeriodKind>(['lesson', 'break', 'assembly', 'other']);

function timeToHm(value: Date | string): string {
  if (typeof value === 'string') {
    const m = value.match(/(\d{2}):(\d{2})/);
    if (m) return `${m[1]}:${m[2]}`;
    return value.slice(0, 5);
  }
  const h = String(value.getUTCHours()).padStart(2, '0');
  const min = String(value.getUTCMinutes()).padStart(2, '0');
  return `${h}:${min}`;
}

function requireHm(value: string, field: string): string {
  if (!/^\d{2}:\d{2}$/.test(value)) {
    throw new TenantAccessError('BELL_TIME_INVALID', `${field} must be HH:MM`);
  }
  return value;
}

async function ensureBellSchedule(client: PoolClient): Promise<string> {
  const existing = await client.query<{ id: string }>(
    `SELECT id FROM bell_schedules ORDER BY updated_at DESC NULLS LAST LIMIT 1`,
  );
  if (existing.rows[0]) return existing.rows[0].id;
  const id = newId();
  await client.query(
    `INSERT INTO bell_schedules (id, week_days) VALUES ($1, ARRAY[1,2,3,4,5]::SMALLINT[])`,
    [id],
  );
  return id;
}

export async function getBellSchedule(client: PoolClient): Promise<BellSchedule> {
  const scheduleId = await ensureBellSchedule(client);
  const schedule = await client.query(
    `SELECT id, week_days, updated_at FROM bell_schedules WHERE id = $1`,
    [scheduleId],
  );
  const row = schedule.rows[0]!;
  const periods = await client.query(
    `SELECT id, sort_order, name, kind,
            to_char(starts_at, 'HH24:MI') AS starts_at,
            to_char(ends_at, 'HH24:MI') AS ends_at
     FROM bell_periods WHERE bell_schedule_id = $1
     ORDER BY sort_order ASC`,
    [scheduleId],
  );
  return {
    id: String(row.id),
    weekDays: (row.week_days as number[]).map(Number),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
    periods: periods.rows.map((p) => ({
      id: String(p.id),
      sortOrder: Number(p.sort_order),
      name: String(p.name),
      kind: p.kind as BellPeriodKind,
      startsAt: timeToHm(String(p.starts_at)),
      endsAt: timeToHm(String(p.ends_at)),
    })),
  };
}

export async function saveBellSchedule(
  client: PoolClient,
  accountId: string,
  input: {
    weekDays: number[];
    periods: Array<{
      id?: string;
      name: string;
      kind: string;
      startsAt: string;
      endsAt: string;
    }>;
  },
): Promise<BellSchedule> {
  const weekDays = [...new Set((input.weekDays ?? []).map(Number))]
    .filter((d) => d >= 1 && d <= 7)
    .sort((a, b) => a - b);
  if (weekDays.length === 0) {
    throw new TenantAccessError('BELL_WEEK_REQUIRED', 'select at least one school week day');
  }
  const periods = input.periods ?? [];
  if (periods.length > 40) {
    throw new TenantAccessError('BELL_PERIODS_LIMIT', 'at most 40 periods');
  }

  const normalized = periods.map((p, index) => {
    const name = String(p.name ?? '').trim().slice(0, 80);
    if (!name) throw new TenantAccessError('BELL_NAME_REQUIRED', 'period name required');
    const kind = String(p.kind ?? 'lesson') as BellPeriodKind;
    if (!KINDS.has(kind)) throw new TenantAccessError('BELL_KIND_INVALID', 'invalid period kind');
    const startsAt = requireHm(String(p.startsAt ?? ''), 'startsAt');
    const endsAt = requireHm(String(p.endsAt ?? ''), 'endsAt');
    if (endsAt <= startsAt) {
      throw new TenantAccessError('BELL_RANGE_INVALID', 'ends must be after starts');
    }
    return {
      id: p.id?.trim() || newId(),
      sortOrder: index + 1,
      name,
      kind,
      startsAt,
      endsAt,
    };
  });

  for (let i = 1; i < normalized.length; i += 1) {
    if (normalized[i]!.startsAt < normalized[i - 1]!.endsAt) {
      throw new TenantAccessError(
        'BELL_OVERLAP',
        'periods must be in chronological order without overlap',
      );
    }
  }

  await client.query('BEGIN');
  try {
    const scheduleId = await ensureBellSchedule(client);
    await client.query(
      `UPDATE bell_schedules
       SET week_days = $2::SMALLINT[], updated_at = now(), updated_by = $3
       WHERE id = $1`,
      [scheduleId, weekDays, accountId],
    );
    await client.query(`DELETE FROM bell_periods WHERE bell_schedule_id = $1`, [scheduleId]);
    for (const p of normalized) {
      await client.query(
        `INSERT INTO bell_periods
           (id, bell_schedule_id, sort_order, name, kind, starts_at, ends_at)
         VALUES ($1,$2,$3,$4,$5,$6::time,$7::time)`,
        [p.id, scheduleId, p.sortOrder, p.name, p.kind, p.startsAt, p.endsAt],
      );
    }
    await client.query(
      `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
       VALUES ($1,$2,'timesheet.bell.save','bell_schedule',$3,$4)`,
      [
        newId(),
        accountId,
        scheduleId,
        `Saved bell schedule (${normalized.length} periods, ${weekDays.length} days)`,
      ],
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
  return getBellSchedule(client);
}

async function mapTimetable(client: PoolClient, id: string): Promise<ClassTimetable> {
  const tt = await client.query(
    `SELECT id, class_group_id, academic_year_id, term_id, status
     FROM class_timetables WHERE id = $1`,
    [id],
  );
  if (!tt.rows[0]) throw new TenantAccessError('TIMETABLE_NOT_FOUND', 'timetable not found');
  const slots = await client.query(
    `SELECT s.id, s.bell_period_id, s.weekday, s.activity_label,
            s.subject_id, s.staff_profile_id, s.room_id,
            sub.name AS subject_name,
            trim(concat_ws(' ', sp.given_name, sp.family_name)) AS teacher_name,
            rm.name AS room_name, rm.code AS room_code
     FROM class_timetable_slots s
     LEFT JOIN subjects sub ON sub.id = s.subject_id
     LEFT JOIN staff_profiles sp ON sp.id = s.staff_profile_id
     LEFT JOIN teaching_rooms rm ON rm.id = s.room_id
     WHERE s.timetable_id = $1`,
    [id],
  );
  const row = tt.rows[0];
  return {
    id: String(row.id),
    classGroupId: String(row.class_group_id),
    academicYearId: String(row.academic_year_id),
    termId: row.term_id == null ? null : String(row.term_id),
    status: row.status as 'draft' | 'published',
    slots: slots.rows.map((s) => ({
      id: String(s.id),
      bellPeriodId: String(s.bell_period_id),
      weekday: Number(s.weekday),
      activityLabel: s.activity_label == null ? null : String(s.activity_label),
      subjectId: s.subject_id == null ? null : String(s.subject_id),
      staffProfileId: s.staff_profile_id == null ? null : String(s.staff_profile_id),
      roomId: s.room_id == null ? null : String(s.room_id),
      subjectName: s.subject_name == null ? null : String(s.subject_name),
      teacherName: s.teacher_name ? String(s.teacher_name) : null,
      roomName: s.room_name == null ? null : String(s.room_name),
      roomCode: s.room_code == null ? null : String(s.room_code),
    })),
  };
}

export async function getClassTimetable(
  client: PoolClient,
  filter: { classGroupId: string; academicYearId: string; termId?: string | null },
): Promise<{
  bell: BellSchedule;
  wholeYear: ClassTimetable | null;
  term: ClassTimetable | null;
  active: ClassTimetable | null;
  scope: 'year' | 'term' | 'none';
  rooms: TeachingRoom[];
  subjects: Array<{ id: string; code: string; name: string; active: boolean }>;
  staff: Array<{ id: string; givenName: string; familyName: string }>;
}> {
  const classGroupId = String(filter.classGroupId ?? '').trim();
  const academicYearId = String(filter.academicYearId ?? '').trim();
  const termId = filter.termId?.trim() || null;
  if (!classGroupId || !academicYearId) {
    throw new TenantAccessError('TIMETABLE_FILTER_REQUIRED', 'class and academic year required');
  }

  const klass = await client.query(
    `SELECT id FROM class_groups WHERE id = $1 AND academic_year_id = $2`,
    [classGroupId, academicYearId],
  );
  if (!klass.rows[0]) throw new TenantAccessError('CLASS_NOT_FOUND', 'class not found for year');

  if (termId) {
    const term = await client.query(
      `SELECT id FROM academic_terms WHERE id = $1 AND academic_year_id = $2`,
      [termId, academicYearId],
    );
    if (!term.rows[0]) throw new TenantAccessError('TERM_NOT_FOUND', 'term not found for year');
  }

  const bell = await getBellSchedule(client);
  const yearRow = await client.query(
    `SELECT id FROM class_timetables
     WHERE class_group_id = $1 AND academic_year_id = $2 AND term_id IS NULL`,
    [classGroupId, academicYearId],
  );
  const wholeYear = yearRow.rows[0] ? await mapTimetable(client, String(yearRow.rows[0].id)) : null;

  let termTt: ClassTimetable | null = null;
  if (termId) {
    const termRow = await client.query(
      `SELECT id FROM class_timetables
       WHERE class_group_id = $1 AND academic_year_id = $2 AND term_id = $3`,
      [classGroupId, academicYearId, termId],
    );
    if (termRow.rows[0]) termTt = await mapTimetable(client, String(termRow.rows[0].id));
  }

  const active = termTt ?? wholeYear;
  const scope: 'year' | 'term' | 'none' = termTt ? 'term' : wholeYear ? 'year' : 'none';
  const rooms = await listTeachingRooms(client);
  const subjects = (await listSubjects(client)).map((s) => ({
    id: s.id,
    code: s.code,
    name: s.name,
    active: s.active,
  }));
  const staff = (await listStaffProfiles(client)).map((s) => ({
    id: s.id,
    givenName: s.givenName,
    familyName: s.familyName,
  }));
  return { bell, wholeYear, term: termTt, active, scope, rooms, subjects, staff };
}

async function seedEmptySlots(
  client: PoolClient,
  timetableId: string,
  weekDays: number[],
  periodIds: string[],
) {
  for (const periodId of periodIds) {
    for (const day of weekDays) {
      await client.query(
        `INSERT INTO class_timetable_slots
           (id, timetable_id, bell_period_id, weekday, activity_label)
         VALUES ($1,$2,$3,$4,NULL)
         ON CONFLICT (timetable_id, bell_period_id, weekday) DO NOTHING`,
        [newId(), timetableId, periodId, day],
      );
    }
  }
}

export async function createClassTimetable(
  client: PoolClient,
  accountId: string,
  input: {
    classGroupId: string;
    academicYearId: string;
    termId?: string | null;
    mode: 'empty' | 'copy_year';
  },
): Promise<ClassTimetable> {
  const classGroupId = String(input.classGroupId ?? '').trim();
  const academicYearId = String(input.academicYearId ?? '').trim();
  const termId = input.termId?.trim() || null;
  const mode = input.mode === 'copy_year' ? 'copy_year' : 'empty';

  const bell = await getBellSchedule(client);
  if (bell.periods.length === 0) {
    throw new TenantAccessError(
      'BELL_REQUIRED',
      'set the bell schedule before creating a class timesheet',
    );
  }

  const klass = await client.query(
    `SELECT id FROM class_groups WHERE id = $1 AND academic_year_id = $2`,
    [classGroupId, academicYearId],
  );
  if (!klass.rows[0]) throw new TenantAccessError('CLASS_NOT_FOUND', 'class not found for year');

  if (termId) {
    const term = await client.query(
      `SELECT id FROM academic_terms WHERE id = $1 AND academic_year_id = $2`,
      [termId, academicYearId],
    );
    if (!term.rows[0]) throw new TenantAccessError('TERM_NOT_FOUND', 'term not found for year');
  }

  const existing = await client.query(
    termId
      ? `SELECT id FROM class_timetables
         WHERE class_group_id = $1 AND academic_year_id = $2 AND term_id = $3`
      : `SELECT id FROM class_timetables
         WHERE class_group_id = $1 AND academic_year_id = $2 AND term_id IS NULL`,
    termId ? [classGroupId, academicYearId, termId] : [classGroupId, academicYearId],
  );
  if (existing.rows[0]) {
    throw new TenantAccessError('TIMETABLE_EXISTS', 'timetable already exists for this scope');
  }

  if (mode === 'copy_year' && !termId) {
    throw new TenantAccessError('COPY_YEAR_TERM_ONLY', 'copy_year only applies when creating a term timetable');
  }

  await client.query('BEGIN');
  try {
    const id = newId();
    await client.query(
      `INSERT INTO class_timetables
         (id, class_group_id, academic_year_id, term_id, status, created_by)
       VALUES ($1,$2,$3,$4,'draft',$5)`,
      [id, classGroupId, academicYearId, termId, accountId],
    );

    if (mode === 'copy_year') {
      const yearTt = await client.query(
        `SELECT id FROM class_timetables
         WHERE class_group_id = $1 AND academic_year_id = $2 AND term_id IS NULL`,
        [classGroupId, academicYearId],
      );
      if (!yearTt.rows[0]) {
        throw new TenantAccessError('YEAR_TIMETABLE_MISSING', 'no whole-year timetable to copy');
      }
      const sourceSlots = await client.query(
        `SELECT bell_period_id, weekday, activity_label, subject_id, staff_profile_id, room_id
         FROM class_timetable_slots WHERE timetable_id = $1`,
        [yearTt.rows[0].id],
      );
      for (const s of sourceSlots.rows) {
        await client.query(
          `INSERT INTO class_timetable_slots
             (id, timetable_id, bell_period_id, weekday, activity_label,
              subject_id, staff_profile_id, room_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            newId(),
            id,
            s.bell_period_id,
            s.weekday,
            s.activity_label,
            s.subject_id,
            s.staff_profile_id,
            s.room_id,
          ],
        );
      }
      if (sourceSlots.rows.length === 0) {
        await seedEmptySlots(
          client,
          id,
          bell.weekDays,
          bell.periods.map((p) => p.id),
        );
      }
    } else {
      await seedEmptySlots(
        client,
        id,
        bell.weekDays,
        bell.periods.map((p) => p.id),
      );
    }

    await client.query(
      `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
       VALUES ($1,$2,'timesheet.timetable.create','class_timetable',$3,$4)`,
      [
        newId(),
        accountId,
        id,
        `Created ${termId ? 'term' : 'whole-year'} timesheet (${mode})`,
      ],
    );
    await client.query('COMMIT');
    return mapTimetable(client, id);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

export async function deleteClassTimetable(
  client: PoolClient,
  accountId: string,
  timetableId: string,
): Promise<void> {
  await client.query('BEGIN');
  try {
    const existing = await client.query(`SELECT id FROM class_timetables WHERE id = $1`, [
      timetableId,
    ]);
    if (!existing.rows[0]) throw new TenantAccessError('TIMETABLE_NOT_FOUND', 'timetable not found');
    await client.query(`DELETE FROM class_timetables WHERE id = $1`, [timetableId]);
    await client.query(
      `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
       VALUES ($1,$2,'timesheet.timetable.delete','class_timetable',$3,'Deleted class timesheet')`,
      [newId(), accountId, timetableId],
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

async function optionalUuid(
  client: PoolClient,
  value: string | null | undefined,
  table: 'subjects' | 'staff_profiles' | 'teaching_rooms',
  code: string,
): Promise<string | null> {
  const id = value == null ? '' : String(value).trim();
  if (!id) return null;
  const found = await client.query(`SELECT id FROM ${table} WHERE id = $1`, [id]);
  if (!found.rows[0]) throw new TenantAccessError(code, `${table.replace('_', ' ')} not found`);
  return id;
}

async function assertSlotNoClash(
  client: PoolClient,
  input: {
    timetableId: string;
    bellPeriodId: string;
    weekday: number;
    staffProfileId: string | null;
    roomId: string | null;
  },
): Promise<void> {
  if (input.staffProfileId) {
    const clash = await client.query(
      `SELECT c.name AS class_name
       FROM class_timetable_slots s
       JOIN class_timetables t ON t.id = s.timetable_id
       JOIN class_groups c ON c.id = t.class_group_id
       WHERE s.bell_period_id = $1 AND s.weekday = $2
         AND s.staff_profile_id = $3 AND t.id <> $4
       LIMIT 1`,
      [input.bellPeriodId, input.weekday, input.staffProfileId, input.timetableId],
    );
    if (clash.rows[0]) {
      throw new TenantAccessError(
        'TIMETABLE_TEACHER_CLASH',
        `that teacher is already allocated in ${String(clash.rows[0].class_name)} at this period`,
      );
    }
  }
  if (input.roomId) {
    const clash = await client.query(
      `SELECT c.name AS class_name
       FROM class_timetable_slots s
       JOIN class_timetables t ON t.id = s.timetable_id
       JOIN class_groups c ON c.id = t.class_group_id
       WHERE s.bell_period_id = $1 AND s.weekday = $2
         AND s.room_id = $3 AND t.id <> $4
       LIMIT 1`,
      [input.bellPeriodId, input.weekday, input.roomId, input.timetableId],
    );
    if (clash.rows[0]) {
      throw new TenantAccessError(
        'TIMETABLE_ROOM_CLASH',
        `that room is already allocated in ${String(clash.rows[0].class_name)} at this period`,
      );
    }
  }
}

export async function upsertTimetableSlot(
  client: PoolClient,
  accountId: string,
  input: {
    timetableId: string;
    bellPeriodId: string;
    weekday: number;
    activityLabel?: string | null;
    subjectId?: string | null;
    staffProfileId?: string | null;
    roomId?: string | null;
  },
): Promise<ClassTimetable> {
  const timetableId = String(input.timetableId ?? '').trim();
  const bellPeriodId = String(input.bellPeriodId ?? '').trim();
  const weekday = Number(input.weekday);
  if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) {
    throw new TenantAccessError('WEEKDAY_INVALID', 'weekday must be 1–7');
  }
  const label =
    input.activityLabel == null ? null : String(input.activityLabel).trim().slice(0, 120) || null;

  const tt = await client.query(`SELECT id FROM class_timetables WHERE id = $1`, [timetableId]);
  if (!tt.rows[0]) throw new TenantAccessError('TIMETABLE_NOT_FOUND', 'timetable not found');
  const period = await client.query(`SELECT id, kind FROM bell_periods WHERE id = $1`, [
    bellPeriodId,
  ]);
  if (!period.rows[0]) throw new TenantAccessError('BELL_PERIOD_NOT_FOUND', 'period not found');

  const subjectId = await optionalUuid(client, input.subjectId, 'subjects', 'SUBJECT_NOT_FOUND');
  const staffProfileId = await optionalUuid(
    client,
    input.staffProfileId,
    'staff_profiles',
    'STAFF_NOT_FOUND',
  );
  const roomId = await optionalUuid(client, input.roomId, 'teaching_rooms', 'ROOM_NOT_FOUND');
  await assertSlotNoClash(client, {
    timetableId,
    bellPeriodId,
    weekday,
    staffProfileId,
    roomId,
  });

  await client.query(
    `INSERT INTO class_timetable_slots
       (id, timetable_id, bell_period_id, weekday, activity_label,
        subject_id, staff_profile_id, room_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (timetable_id, bell_period_id, weekday)
     DO UPDATE SET activity_label = EXCLUDED.activity_label,
                   subject_id = EXCLUDED.subject_id,
                   staff_profile_id = EXCLUDED.staff_profile_id,
                   room_id = EXCLUDED.room_id`,
    [newId(), timetableId, bellPeriodId, weekday, label, subjectId, staffProfileId, roomId],
  );
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,'timesheet.slot.upsert','class_timetable',$3,$4)`,
    [newId(), accountId, timetableId, `Updated timesheet slot weekday ${weekday}`],
  );
  return mapTimetable(client, timetableId);
}

export async function setTimetableStatus(
  client: PoolClient,
  accountId: string,
  timetableId: string,
  status: 'draft' | 'published',
): Promise<ClassTimetable> {
  const existing = await mapTimetable(client, timetableId);
  if (status === 'published') {
    for (const slot of existing.slots) {
      await assertSlotNoClash(client, {
        timetableId,
        bellPeriodId: slot.bellPeriodId,
        weekday: slot.weekday,
        staffProfileId: slot.staffProfileId,
        roomId: slot.roomId,
      });
    }
  }
  await client.query(`UPDATE class_timetables SET status = $2 WHERE id = $1`, [timetableId, status]);
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,$3,'class_timetable',$4,$5)`,
    [
      newId(),
      accountId,
      status === 'published' ? 'timesheet.timetable.publish' : 'timesheet.timetable.unpublish',
      timetableId,
      status === 'published' ? 'Published class timesheet' : 'Unpublished class timesheet',
    ],
  );
  return mapTimetable(client, timetableId);
}

function mapRoom(r: Record<string, unknown>): TeachingRoom {
  return {
    id: String(r.id),
    name: String(r.name),
    code: String(r.code),
    capacity: r.capacity == null ? null : Number(r.capacity),
    active: Boolean(r.active),
  };
}

export async function listTeachingRooms(client: PoolClient): Promise<TeachingRoom[]> {
  const rows = await client.query(
    `SELECT id, name, code, capacity, active FROM teaching_rooms ORDER BY lower(name) ASC`,
  );
  return rows.rows.map((r) => mapRoom(r as Record<string, unknown>));
}

export async function createTeachingRoom(
  client: PoolClient,
  accountId: string,
  input: { name: string; code: string; capacity?: number | null },
): Promise<TeachingRoom> {
  const name = String(input.name ?? '').trim().slice(0, 80);
  const code = String(input.code ?? '').trim().slice(0, 32);
  const capacity =
    input.capacity == null || input.capacity === undefined ? null : Number(input.capacity);
  if (!name) throw new TenantAccessError('ROOM_NAME_REQUIRED', 'room name is required');
  if (!code) throw new TenantAccessError('ROOM_CODE_REQUIRED', 'room code is required');
  if (capacity != null && (!Number.isInteger(capacity) || capacity < 1)) {
    throw new TenantAccessError('ROOM_CAPACITY_INVALID', 'capacity must be a positive whole number');
  }
  const id = newId();
  try {
    await client.query(
      `INSERT INTO teaching_rooms (id, name, code, capacity, created_by)
       VALUES ($1,$2,$3,$4,$5)`,
      [id, name, code, capacity, accountId],
    );
  } catch (err) {
    const codeName = (err as { code?: string }).code;
    if (codeName === '23505') {
      throw new TenantAccessError('ROOM_CODE_TAKEN', 'another room already uses that code');
    }
    throw err;
  }
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,'timesheet.room.create','teaching_room',$3,$4)`,
    [newId(), accountId, id, `Created teaching room ${code}`],
  );
  const row = await client.query(`SELECT id, name, code, capacity, active FROM teaching_rooms WHERE id = $1`, [
    id,
  ]);
  return mapRoom(row.rows[0] as Record<string, unknown>);
}
