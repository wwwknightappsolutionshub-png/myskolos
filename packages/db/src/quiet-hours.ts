import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { enqueuePushOutbox } from './push.js';
import { accountHasRole } from './school-setup.js';

export const QUIET_HOURS_TIME_ZONE = 'Africa/Lagos';
export const QUIET_HOURS_POLICY = 'myskolos.quiet-hours.v1';
const HM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export type QuietHoursPreference = {
  id: string;
  accountId: string | null;
  enabled: boolean;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  updatedAt: string;
  updatedBy: string | null;
};

export type QuietHoursEffective = QuietHoursPreference & {
  source: 'account' | 'school';
  schoolPolicy: QuietHoursPreference;
};

function requireHm(value: string, field: string): string {
  const trimmed = value.trim();
  if (!HM_RE.test(trimmed)) {
    throw new TenantAccessError('VALIDATION_ERROR', `${field} must be HH:MM in 24-hour time`);
  }
  return trimmed;
}

function hmFromTime(value: unknown): string {
  if (typeof value === 'string') return value.slice(0, 5);
  if (value instanceof Date) {
    return `${String(value.getUTCHours()).padStart(2, '0')}:${String(value.getUTCMinutes()).padStart(2, '0')}`;
  }
  return String(value).slice(0, 5);
}

function mapPref(r: Record<string, unknown>): QuietHoursPreference {
  return {
    id: String(r.id),
    accountId: r.account_id == null ? null : String(r.account_id),
    enabled: Boolean(r.enabled),
    startsAt: hmFromTime(r.starts_at),
    endsAt: hmFromTime(r.ends_at),
    timeZone: String(r.time_zone ?? QUIET_HOURS_TIME_ZONE),
    updatedAt: new Date(String(r.updated_at)).toISOString(),
    updatedBy: r.updated_by == null ? null : String(r.updated_by),
  };
}

function minutesFromHm(hm: string): number {
  const [h, m] = hm.split(':').map((p) => Number(p));
  return (h ?? 0) * 60 + (m ?? 0);
}

export function minutesOfDayInZone(now: Date, timeZone = QUIET_HOURS_TIME_ZONE): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const rawH = Number(parts.find((p) => p.type === 'hour')?.value);
  const rawM = Number(parts.find((p) => p.type === 'minute')?.value);
  const hour = !Number.isFinite(rawH) || rawH === 24 ? 0 : rawH;
  const minute = Number.isFinite(rawM) ? rawM : 0;
  return hour * 60 + minute;
}

export function ymdInZone(now: Date, timeZone = QUIET_HOURS_TIME_ZONE): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Africa/Lagos is UTC+01 with no daylight-saving transition. */
export function lagosDateTime(ymd: string, hm: string): Date {
  return new Date(`${ymd}T${hm.length === 5 ? `${hm}:00` : hm}+01:00`);
}

export function addCalendarDays(ymd: string, days: number): string {
  const t = Date.parse(`${ymd}T00:00:00Z`);
  return new Date(t + days * 86_400_000).toISOString().slice(0, 10);
}

export function isInQuietHours(
  now: Date,
  startsAt: string,
  endsAt: string,
  timeZone = QUIET_HOURS_TIME_ZONE,
): boolean {
  const t = minutesOfDayInZone(now, timeZone);
  const s = minutesFromHm(startsAt);
  const e = minutesFromHm(endsAt);
  if (s === e) return false;
  if (s < e) return t >= s && t < e;
  return t >= s || t < e;
}

export function quietHoursResumeAt(
  now: Date,
  startsAt: string,
  endsAt: string,
  timeZone = QUIET_HOURS_TIME_ZONE,
): Date {
  if (!isInQuietHours(now, startsAt, endsAt, timeZone)) return now;
  const today = ymdInZone(now, timeZone);
  const todayEnd = lagosDateTime(today, endsAt);
  if (todayEnd > now) return todayEnd;
  return lagosDateTime(addCalendarDays(today, 1), endsAt);
}

async function loadSchoolPolicy(client: PoolClient): Promise<QuietHoursPreference> {
  const row = await client.query(`SELECT * FROM notification_quiet_hours WHERE account_id IS NULL LIMIT 1`);
  if (!row.rows[0]) {
    throw new TenantAccessError('QUIET_HOURS_MISSING', 'school quiet-hours policy is not configured');
  }
  return mapPref(row.rows[0] as Record<string, unknown>);
}

export async function getSchoolQuietHours(client: PoolClient): Promise<QuietHoursPreference> {
  return loadSchoolPolicy(client);
}

export async function getEffectiveQuietHours(
  client: PoolClient,
  accountId: string,
): Promise<QuietHoursEffective> {
  const schoolPolicy = await loadSchoolPolicy(client);
  const own = await client.query(`SELECT * FROM notification_quiet_hours WHERE account_id = $1`, [
    accountId,
  ]);
  if (!own.rows[0]) {
    return { ...schoolPolicy, source: 'school', schoolPolicy };
  }
  return { ...mapPref(own.rows[0] as Record<string, unknown>), source: 'account', schoolPolicy };
}

async function writePref(
  client: PoolClient,
  actorId: string,
  accountId: string | null,
  patch: { enabled?: boolean | undefined; startsAt?: string | undefined; endsAt?: string | undefined },
): Promise<QuietHoursPreference> {
  const current =
    accountId == null
      ? await loadSchoolPolicy(client)
      : (
          await client.query(`SELECT * FROM notification_quiet_hours WHERE account_id = $1`, [accountId])
        ).rows[0]
        ? mapPref(
            (
              await client.query(`SELECT * FROM notification_quiet_hours WHERE account_id = $1`, [
                accountId,
              ])
            ).rows[0] as Record<string, unknown>,
          )
        : await loadSchoolPolicy(client);
  const enabled = patch.enabled ?? current.enabled;
  const startsAt = patch.startsAt != null ? requireHm(patch.startsAt, 'startsAt') : current.startsAt;
  const endsAt = patch.endsAt != null ? requireHm(patch.endsAt, 'endsAt') : current.endsAt;
  if (startsAt === endsAt) {
    throw new TenantAccessError('VALIDATION_ERROR', 'quiet hours must cover a non-zero interval');
  }
  if (accountId == null) {
    await client.query(
      `UPDATE notification_quiet_hours
       SET enabled = $1, starts_at = $2::time, ends_at = $3::time, updated_at = now(), updated_by = $4
       WHERE account_id IS NULL`,
      [enabled, startsAt, endsAt, actorId],
    );
  } else {
    await client.query(
      `INSERT INTO notification_quiet_hours
         (id, account_id, enabled, starts_at, ends_at, time_zone, updated_by)
       VALUES ($1,$2,$3,$4::time,$5::time,$6,$7)
       ON CONFLICT (account_id) DO UPDATE SET
         enabled = EXCLUDED.enabled,
         starts_at = EXCLUDED.starts_at,
         ends_at = EXCLUDED.ends_at,
         updated_at = now(),
         updated_by = EXCLUDED.updated_by`,
      [newId(), accountId, enabled, startsAt, endsAt, QUIET_HOURS_TIME_ZONE, actorId],
    );
  }
  const saved =
    accountId == null
      ? await loadSchoolPolicy(client)
      : await getEffectiveQuietHours(client, accountId);
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [
      newId(),
      actorId,
      accountId == null ? 'quiet_hours.school_update' : 'quiet_hours.account_update',
      'notification_quiet_hours',
      saved.id,
      `${enabled ? 'on' : 'off'} ${startsAt}–${endsAt} ${QUIET_HOURS_TIME_ZONE}`,
    ],
  );
  if (accountId) {
    await recomputeDeferredForAccount(client, accountId);
  } else {
    await recomputeDeferredForInheritors(client);
  }
  return saved;
}

export async function updateOwnQuietHours(
  client: PoolClient,
  accountId: string,
  patch: { enabled?: boolean | undefined; startsAt?: string | undefined; endsAt?: string | undefined },
): Promise<QuietHoursEffective> {
  if (patch.enabled === undefined && patch.startsAt === undefined && patch.endsAt === undefined) {
    throw new TenantAccessError('VALIDATION_ERROR', 'quiet hours patch is empty');
  }
  await writePref(client, accountId, accountId, patch);
  return getEffectiveQuietHours(client, accountId);
}

export async function updateSchoolQuietHours(
  client: PoolClient,
  actorId: string,
  patch: { enabled?: boolean | undefined; startsAt?: string | undefined; endsAt?: string | undefined },
): Promise<QuietHoursPreference> {
  if (!(await accountHasRole(client, actorId, 'school_admin'))) {
    throw new TenantAccessError('QUIET_HOURS_ADMIN_REQUIRED', 'only school_admin can change school quiet hours');
  }
  if (patch.enabled === undefined && patch.startsAt === undefined && patch.endsAt === undefined) {
    throw new TenantAccessError('VALIDATION_ERROR', 'quiet hours patch is empty');
  }
  return writePref(client, actorId, null, patch);
}

export async function planNotificationDelivery(
  client: PoolClient,
  accountId: string,
  input: { urgent?: boolean | undefined; now?: Date | undefined },
): Promise<{
  status: 'available' | 'deferred';
  availableAt: Date;
  quietHoursApplied: boolean;
  urgentBypass: boolean;
}> {
  const now = input.now ?? new Date();
  if (input.urgent) {
    return {
      status: 'available',
      availableAt: now,
      quietHoursApplied: false,
      urgentBypass: true,
    };
  }
  const pref = await getEffectiveQuietHours(client, accountId);
  if (!pref.enabled || !isInQuietHours(now, pref.startsAt, pref.endsAt, pref.timeZone)) {
    return {
      status: 'available',
      availableAt: now,
      quietHoursApplied: false,
      urgentBypass: false,
    };
  }
  return {
    status: 'deferred',
    availableAt: quietHoursResumeAt(now, pref.startsAt, pref.endsAt, pref.timeZone),
    quietHoursApplied: true,
    urgentBypass: false,
  };
}

export async function planSchoolChannelDelivery(
  client: PoolClient,
  input: { urgent?: boolean | undefined; now?: Date | undefined },
): Promise<{ deferred: boolean; availableAt: Date }> {
  const now = input.now ?? new Date();
  if (input.urgent) return { deferred: false, availableAt: now };
  const school = await loadSchoolPolicy(client);
  if (!school.enabled || !isInQuietHours(now, school.startsAt, school.endsAt, school.timeZone)) {
    return { deferred: false, availableAt: now };
  }
  return {
    deferred: true,
    availableAt: quietHoursResumeAt(now, school.startsAt, school.endsAt, school.timeZone),
  };
}

export async function enqueueChannelOutbox(
  client: PoolClient,
  input: {
    accountId?: string | null;
    channel: 'email' | 'sms';
    purpose: string;
    address: string;
    subject?: string | null;
    body: string;
    sourceType?: string | null;
    sourceId?: string | null;
    availableAt: Date;
    status?: 'deferred' | 'released';
  },
): Promise<'inserted' | 'duplicate'> {
  const id = newId();
  const result = await client.query(
    `INSERT INTO notification_channel_outbox
       (id, account_id, channel, purpose, address, subject, body, source_type, source_id, available_at, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     ON CONFLICT (channel, purpose, address, source_type, source_id) DO NOTHING
     RETURNING id`,
    [
      id,
      input.accountId ?? null,
      input.channel,
      input.purpose,
      input.address.trim().toLowerCase(),
      input.subject ?? null,
      input.body,
      input.sourceType ?? '',
      input.sourceId ?? '',
      input.availableAt.toISOString(),
      input.status ?? 'deferred',
    ],
  );
  return result.rowCount ? 'inserted' : 'duplicate';
}

export async function releaseDueInAppNotifications(
  client: PoolClient,
  now = new Date(),
): Promise<Array<{ id: string; accountId: string; kind: string }>> {
  const rows = await client.query(
    `UPDATE in_app_notifications
     SET status = 'available', released_at = now()
     WHERE status = 'deferred' AND available_at <= $1
     RETURNING id, account_id, kind`,
    [now.toISOString()],
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    accountId: String(r.account_id),
    kind: String(r.kind),
  }));
}

export async function listDueChannelOutbox(
  client: PoolClient,
  now = new Date(),
): Promise<
  Array<{
    id: string;
    channel: 'email' | 'sms';
    purpose: string;
    address: string;
    subject: string | null;
    body: string;
  }>
> {
  const rows = await client.query(
    `SELECT id, channel, purpose, address, subject, body
     FROM notification_channel_outbox
     WHERE status = 'deferred' AND available_at <= $1
     ORDER BY available_at ASC
     LIMIT 200`,
    [now.toISOString()],
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    channel: r.channel as 'email' | 'sms',
    purpose: String(r.purpose),
    address: String(r.address),
    subject: r.subject == null ? null : String(r.subject),
    body: String(r.body),
  }));
}

export async function markChannelOutbox(
  client: PoolClient,
  id: string,
  status: 'released' | 'failed' | 'skipped',
  lastError?: string | null,
): Promise<void> {
  await client.query(
    `UPDATE notification_channel_outbox
     SET status = $2,
         released_at = CASE WHEN $2 = 'released' THEN now() ELSE released_at END,
         last_error = $3,
         attempts = attempts + 1
     WHERE id = $1 AND status = 'deferred'`,
    [id, status, lastError ?? null],
  );
}

async function recomputeDeferredForAccount(client: PoolClient, accountId: string): Promise<void> {
  const now = new Date();
  const pref = await getEffectiveQuietHours(client, accountId);
  const rows = await client.query(
    `SELECT id, kind FROM in_app_notifications
     WHERE account_id = $1 AND status = 'deferred' AND urgent_bypass = false`,
    [accountId],
  );
  for (const row of rows.rows) {
    if (!pref.enabled || !isInQuietHours(now, pref.startsAt, pref.endsAt, pref.timeZone)) {
      const updated = await client.query(
        `UPDATE in_app_notifications
         SET status = 'available', available_at = now(), released_at = now(), quiet_hours_applied = false
         WHERE id = $1 AND status = 'deferred'
         RETURNING id`,
        [row.id],
      );
      if (updated.rowCount) {
        await enqueuePushOutbox(client, { accountId, kind: String(row.kind) });
      }
    } else {
      const next = quietHoursResumeAt(now, pref.startsAt, pref.endsAt, pref.timeZone);
      await client.query(
        `UPDATE in_app_notifications SET available_at = $2 WHERE id = $1 AND status = 'deferred'`,
        [row.id, next.toISOString()],
      );
    }
  }
}

async function recomputeDeferredForInheritors(client: PoolClient): Promise<void> {
  const rows = await client.query(
    `SELECT DISTINCT n.account_id
     FROM in_app_notifications n
     WHERE n.status = 'deferred' AND n.urgent_bypass = false
       AND NOT EXISTS (
         SELECT 1 FROM notification_quiet_hours q WHERE q.account_id = n.account_id
       )`,
  );
  for (const row of rows.rows) {
    await recomputeDeferredForAccount(client, String(row.account_id));
  }
}

export async function deferredNotificationCount(client: PoolClient, accountId: string): Promise<number> {
  const row = await client.query(
    `SELECT count(*)::int AS c FROM in_app_notifications
     WHERE account_id = $1 AND status = 'deferred'`,
    [accountId],
  );
  return Number(row.rows[0]?.c ?? 0);
}
