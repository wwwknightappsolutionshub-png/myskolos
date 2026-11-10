import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export type CalendarEvent = {
  id: string;
  title: string;
  body: string;
  eventDate: string;
  endsOn: string;
  category: string;
  showOnWebsite: boolean;
  askReply: boolean;
  createdBy: string;
  sourceType: string | null;
  sourceId: string | null;
  createdAt: string;
};

export type CalendarHoliday = {
  code: string;
  title: string;
  startsOn: string;
  endsOn: string;
  expected: boolean;
  hidden?: boolean;
};

export type CalendarTermMark = {
  id: string;
  title: string;
  eventDate: string;
  kind: 'begins' | 'ends';
};

function isoDate(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

function mapEvent(r: Record<string, unknown>): CalendarEvent {
  const start = isoDate(r.event_date);
  return {
    id: String(r.id),
    title: String(r.title),
    body: String(r.body ?? ''),
    eventDate: start,
    endsOn: r.ends_on == null ? start : isoDate(r.ends_on),
    category: String(r.category ?? 'event'),
    showOnWebsite: Boolean(r.show_on_website),
    askReply: Boolean(r.ask_reply),
    createdBy: String(r.created_by),
    sourceType: r.source_type == null ? null : String(r.source_type),
    sourceId: r.source_id == null ? null : String(r.source_id),
    createdAt: new Date(String(r.created_at)).toISOString(),
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function ymd(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function addDays(iso: string, days: number): string {
  const parts = iso.split('-').map(Number);
  const y = parts[0];
  const m = parts[1];
  const d = parts[2];
  if (y == null || m == null || d == null) {
    throw new Error('invalid ISO date');
  }
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return ymd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return ymd(year, month, day);
}

const EID_FITR_EXPECTED: Record<number, [string, string]> = {
  2025: ['2025-03-31', '2025-04-01'],
  2026: ['2026-03-20', '2026-03-21'],
  2027: ['2027-03-09', '2027-03-10'],
  2028: ['2028-02-26', '2028-02-27'],
  2029: ['2029-02-14', '2029-02-15'],
};

function overlaps(a0: string, a1: string, b0: string, b1: string): boolean {
  return a0 <= b1 && a1 >= b0;
}

export function nigeriaPublicHolidays(from: string, to: string): CalendarHoliday[] {
  const startYear = Number(from.slice(0, 4));
  const endYear = Number(to.slice(0, 4));
  const out: CalendarHoliday[] = [];
  for (let year = startYear; year <= endYear; year += 1) {
    const easter = easterSunday(year);
    const rows: CalendarHoliday[] = [
      { code: `ng:new_year:${year}`, title: "New Year's Day", startsOn: ymd(year, 1, 1), endsOn: ymd(year, 1, 1), expected: false },
      { code: `ng:workers:${year}`, title: 'Workers’ Day', startsOn: ymd(year, 5, 1), endsOn: ymd(year, 5, 1), expected: false },
      { code: `ng:democracy:${year}`, title: 'Democracy Day', startsOn: ymd(year, 6, 12), endsOn: ymd(year, 6, 12), expected: false },
      { code: `ng:independence:${year}`, title: 'Independence Day', startsOn: ymd(year, 10, 1), endsOn: ymd(year, 10, 1), expected: false },
      { code: `ng:christmas:${year}`, title: 'Christmas Day', startsOn: ymd(year, 12, 25), endsOn: ymd(year, 12, 25), expected: false },
      { code: `ng:boxing:${year}`, title: 'Boxing Day', startsOn: ymd(year, 12, 26), endsOn: ymd(year, 12, 26), expected: false },
      { code: `ng:good_friday:${year}`, title: 'Good Friday', startsOn: addDays(easter, -2), endsOn: addDays(easter, -2), expected: false },
      { code: `ng:easter_monday:${year}`, title: 'Easter Monday', startsOn: addDays(easter, 1), endsOn: addDays(easter, 1), expected: false },
    ];
    const eid = EID_FITR_EXPECTED[year];
    if (eid) {
      rows.push({
        code: `ng:eid_fitr:${year}`,
        title: 'Eid-el-Fitr',
        startsOn: eid[0],
        endsOn: eid[1],
        expected: true,
      });
    }
    for (const row of rows) {
      if (overlaps(row.startsOn, row.endsOn, from, to)) out.push(row);
    }
  }
  return out.sort((a, b) => a.startsOn.localeCompare(b.startsOn) || a.title.localeCompare(b.title));
}

async function isFormTeacher(client: PoolClient, accountId: string): Promise<boolean> {
  const row = await client.query(
    `SELECT 1
     FROM form_teacher_assignments f
     JOIN staff_profiles s ON s.id = f.staff_profile_id
     WHERE s.account_id = $1 AND f.status = 'active'
     LIMIT 1`,
    [accountId],
  );
  return Boolean(row.rows[0]);
}

export async function canViewCalendar(client: PoolClient, accountId: string): Promise<boolean> {
  const roles = await client.query(`SELECT role_id FROM account_roles WHERE account_id = $1`, [
    accountId,
  ]);
  const set = new Set(roles.rows.map((r) => String(r.role_id)));
  return (
    set.has('school_admin') ||
    set.has('accounts') ||
    set.has('bursar') ||
    set.has('driver') ||
    set.has('teacher') ||
    set.has('parent') ||
    set.has('student') ||
    set.has('house_master')
  );
}

export async function canWriteCalendar(client: PoolClient, accountId: string): Promise<boolean> {
  if (await accountHasRole(client, accountId, 'school_admin')) return true;
  if (await accountHasRole(client, accountId, 'accounts')) return true;
  if (await accountHasRole(client, accountId, 'bursar')) return true;
  return isFormTeacher(client, accountId);
}

export async function listCalendarEvents(
  client: PoolClient,
  accountId: string,
  fromDate?: string,
  toDate?: string,
): Promise<CalendarEvent[]> {
  if (!(await canViewCalendar(client, accountId))) {
    throw new TenantAccessError('CALENDAR_FORBIDDEN', 'Calendar is not available for this role');
  }
  const from = fromDate && ISO_DATE.test(fromDate) ? fromDate : '1970-01-01';
  const to = toDate && ISO_DATE.test(toDate) ? toDate : '9999-12-31';
  const rows = await client.query(
    `SELECT * FROM calendar_events
     WHERE event_date <= $2::date AND COALESCE(ends_on, event_date) >= $1::date
     ORDER BY event_date ASC, created_at ASC`,
    [from, to],
  );
  return rows.rows.map((r) => mapEvent(r as Record<string, unknown>));
}

export async function createCalendarEvent(
  client: PoolClient,
  accountId: string,
  input: {
    title: string;
    body?: string | undefined;
    eventDate: string;
    endsOn?: string | undefined;
    category?: string | undefined;
    showOnWebsite?: boolean | undefined;
    askReply?: boolean | undefined;
    sourceType?: string | null | undefined;
    sourceId?: string | null | undefined;
    skipAcl?: boolean | undefined;
  },
): Promise<CalendarEvent> {
  if (!input.skipAcl && !(await canWriteCalendar(client, accountId))) {
    throw new TenantAccessError('CALENDAR_WRITE_FORBIDDEN', 'Not allowed to create calendar events');
  }
  const title = input.title.trim();
  if (!title) throw new TenantAccessError('CALENDAR_TITLE_REQUIRED', 'Title is required');
  if (!ISO_DATE.test(input.eventDate)) {
    throw new TenantAccessError('CALENDAR_DATE_INVALID', 'eventDate must be YYYY-MM-DD');
  }
  const id = newId();
  const endsOn = input.endsOn && ISO_DATE.test(input.endsOn) ? input.endsOn : input.eventDate;
  if (endsOn < input.eventDate) {
    throw new TenantAccessError('CALENDAR_DATE_INVALID', 'End date cannot be before the start date');
  }
  const category = input.category ?? 'event';
  await client.query(
    `INSERT INTO calendar_events (
       id, title, body, event_date, ends_on, category, show_on_website, ask_reply, created_by, source_type, source_id
     ) VALUES ($1,$2,$3,$4::date,$5::date,$6,$7,$8,$9,$10,$11)`,
    [
      id,
      title.slice(0, 200),
      (input.body ?? '').trim().slice(0, 2000),
      input.eventDate,
      endsOn,
      category,
      Boolean(input.showOnWebsite),
      Boolean(input.askReply),
      accountId,
      input.sourceType ?? null,
      input.sourceId && UUID_RE.test(input.sourceId) ? input.sourceId : null,
    ],
  );
  const row = await client.query(`SELECT * FROM calendar_events WHERE id = $1`, [id]);
  return mapEvent(row.rows[0] as Record<string, unknown>);
}

export async function upsertSourcedCalendarEvent(
  client: PoolClient,
  accountId: string,
  input: { title: string; body?: string; eventDate: string; sourceType: string; sourceId: string },
): Promise<void> {
  const title = input.title.slice(0, 200);
  const body = (input.body ?? '').trim().slice(0, 2000);
  const existing = await client.query(
    `SELECT id FROM calendar_events WHERE source_type = $1 AND source_id = $2`,
    [input.sourceType, input.sourceId],
  );
  if (existing.rows[0]) {
    await client.query(
      `UPDATE calendar_events
       SET title = $2, body = $3, event_date = $4::date, updated_at = now()
       WHERE id = $1`,
      [existing.rows[0].id, title, body, input.eventDate],
    );
    return;
  }
  await client.query(
    `INSERT INTO calendar_events (id, title, body, event_date, created_by, source_type, source_id)
     VALUES ($1,$2,$3,$4::date,$5,$6,$7)`,
    [newId(), title, body, input.eventDate, accountId, input.sourceType, input.sourceId],
  );
}

export async function patchCalendarEvent(
  client: PoolClient,
  accountId: string,
  eventId: string,
  input: { title?: string | undefined; body?: string | undefined; eventDate?: string | undefined },
): Promise<CalendarEvent> {
  if (!(await canWriteCalendar(client, accountId))) {
    throw new TenantAccessError('CALENDAR_WRITE_FORBIDDEN', 'Not allowed to edit calendar events');
  }
  if (!UUID_RE.test(eventId)) throw new TenantAccessError('CALENDAR_NOT_FOUND', 'Event not found');
  const existing = await client.query(`SELECT * FROM calendar_events WHERE id = $1`, [eventId]);
  if (!existing.rows[0]) throw new TenantAccessError('CALENDAR_NOT_FOUND', 'Event not found');
  const title = input.title?.trim() ?? String(existing.rows[0].title);
  const body = input.body !== undefined ? input.body.trim() : String(existing.rows[0].body ?? '');
  const eventDate = input.eventDate ?? isoDate(existing.rows[0].event_date);
  if (!ISO_DATE.test(eventDate)) {
    throw new TenantAccessError('CALENDAR_DATE_INVALID', 'eventDate must be YYYY-MM-DD');
  }
  await client.query(
    `UPDATE calendar_events
     SET title = $2, body = $3, event_date = $4::date, updated_at = now()
     WHERE id = $1`,
    [eventId, title.slice(0, 200), body.slice(0, 2000), eventDate],
  );
  const row = await client.query(`SELECT * FROM calendar_events WHERE id = $1`, [eventId]);
  return mapEvent(row.rows[0] as Record<string, unknown>);
}

export async function getSchoolCalendar(
  client: PoolClient,
  accountId: string,
  fromDate?: string,
  toDate?: string,
) {
  if (!(await canViewCalendar(client, accountId))) {
    throw new TenantAccessError('CALENDAR_FORBIDDEN', 'Calendar is not available for this role');
  }
  const year = await client.query(
    `SELECT y.starts_on, y.ends_on
     FROM academic_years y
     JOIN academic_terms t ON t.academic_year_id = y.id
     WHERE CURRENT_DATE BETWEEN t.starts_on AND t.ends_on
     ORDER BY t.starts_on DESC
     LIMIT 1`,
  );
  const fallbackFrom = new Date().toISOString().slice(0, 10);
  const from =
    fromDate && ISO_DATE.test(fromDate)
      ? fromDate
      : year.rows[0]
        ? isoDate(year.rows[0].starts_on)
        : fallbackFrom;
  const to =
    toDate && ISO_DATE.test(toDate)
      ? toDate
      : year.rows[0]
        ? isoDate(year.rows[0].ends_on)
        : addDays(from, 180);
  const events = await listCalendarEvents(client, accountId, from, to);
  const hidden = await client.query(`SELECT holiday_code FROM calendar_hidden_holidays`);
  const hiddenSet = new Set(hidden.rows.map((r) => String(r.holiday_code)));
  const holidays = nigeriaPublicHolidays(from, to).map((h) => ({
    ...h,
    hidden: hiddenSet.has(h.code),
  }));
  const terms = await client.query(
    `SELECT t.id, t.name, t.starts_on, t.ends_on, y.name AS year_name
     FROM academic_terms t
     JOIN academic_years y ON y.id = t.academic_year_id
     WHERE t.starts_on <= $2::date AND t.ends_on >= $1::date
     ORDER BY t.starts_on`,
    [from, to],
  );
  const termMarks: CalendarTermMark[] = [];
  for (const r of terms.rows) {
    const name = `${r.name} (${r.year_name})`;
    const starts = isoDate(r.starts_on);
    const ends = isoDate(r.ends_on);
    if (starts >= from && starts <= to) {
      termMarks.push({ id: `${r.id}:begins`, title: `${name} begins`, eventDate: starts, kind: 'begins' });
    }
    if (ends >= from && ends <= to) {
      termMarks.push({ id: `${r.id}:ends`, title: `${name} ends`, eventDate: ends, kind: 'ends' });
    }
  }
  return {
    from,
    to,
    canWrite: await canWriteCalendar(client, accountId),
    events,
    holidays,
    terms: termMarks,
  };
}

export async function hidePublicHoliday(client: PoolClient, accountId: string, holidayCode: string) {
  if (!(await canWriteCalendar(client, accountId))) {
    throw new TenantAccessError('CALENDAR_WRITE_FORBIDDEN', 'Not allowed to hide holidays');
  }
  const code = holidayCode.trim().slice(0, 80);
  if (!code) throw new TenantAccessError('VALIDATION_ERROR', 'Holiday is required');
  await client.query(
    `INSERT INTO calendar_hidden_holidays (holiday_code, hidden_by) VALUES ($1,$2)
     ON CONFLICT (holiday_code) DO NOTHING`,
    [code, accountId],
  );
  return getSchoolCalendar(client, accountId);
}

export async function showPublicHoliday(client: PoolClient, accountId: string, holidayCode: string) {
  if (!(await canWriteCalendar(client, accountId))) {
    throw new TenantAccessError('CALENDAR_WRITE_FORBIDDEN', 'Not allowed to restore holidays');
  }
  const code = holidayCode.trim().slice(0, 80);
  if (!code) throw new TenantAccessError('VALIDATION_ERROR', 'Holiday is required');
  await client.query(`DELETE FROM calendar_hidden_holidays WHERE holiday_code = $1`, [code]);
  return getSchoolCalendar(client, accountId);
}
