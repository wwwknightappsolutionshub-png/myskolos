/**
 * School-local Web Push devices and generic lock-screen outbox (Slice 4 / OD-09).
 * Payloads never copy in-app titles/bodies (child names, fees, health).
 */
import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { listAccountRoles } from './school-setup.js';

const PUSH_RECIPIENT_ROLES = new Set(['school_admin', 'teacher', 'parent']);

export const PUSH_GENERIC_HREF = '/app/notifications';

const GENERIC_TITLE_BY_KIND: Record<string, string> = {
  chat_message: 'New school message',
  school_broadcast: 'New school notice',
  platform_broadcast: 'New platform notice',
  system: 'School notice',
  transport: 'School notice',
  hostel: 'School notice',
  medics: 'School notice',
};

export type PushDevicePublic = {
  id: string;
  createdAt: string;
  userAgent: string | null;
  endpointHost: string;
};

export type PushOutboxPublic = {
  id: string;
  title: string;
  href: string;
  kind: string;
  createdAt: string;
};

export function genericPushTitle(kind: string): string {
  return GENERIC_TITLE_BY_KIND[kind] ?? 'School notice';
}

/** Fail closed if a lock-screen payload would carry school-record text. */
export function assertGenericPushPayload(input: { title: string; href: string; body?: string }): void {
  const title = input.title.trim();
  if (!title || title.length > 80) {
    throw new TenantAccessError('PUSH_PAYLOAD_INVALID', 'Push title must be a short generic label');
  }
  const lowered = title.toLowerCase();
  const forbidden = ['fee', '₦', 'ngn', 'mark', 'score', 'clinic', 'sick', 'balance', 'invoice'];
  if (forbidden.some((w) => lowered.includes(w))) {
    throw new TenantAccessError('PUSH_PAYLOAD_PII', 'Lock-screen copy must not include school-record detail');
  }
  if (input.body && input.body.trim().length > 0) {
    throw new TenantAccessError('PUSH_PAYLOAD_PII', 'Push body must be empty on the lock screen');
  }
  if (!input.href.startsWith('/app/')) {
    throw new TenantAccessError('PUSH_PAYLOAD_INVALID', 'Push deep link must stay inside /app/');
  }
}

export function parsePushEndpoint(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new TenantAccessError('PUSH_ENDPOINT_INVALID', 'Push endpoint must be a URL');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new TenantAccessError('PUSH_ENDPOINT_INVALID', 'Push endpoint must be http(s)');
  }
  if (url.username || url.password) {
    throw new TenantAccessError('PUSH_ENDPOINT_INVALID', 'Push endpoint must not include credentials');
  }
  return url;
}

async function assertPushRecipientRole(client: PoolClient, accountId: string): Promise<void> {
  const roles = await listAccountRoles(client, accountId);
  if (!roles.some((r) => PUSH_RECIPIENT_ROLES.has(r))) {
    throw new TenantAccessError(
      'PUSH_ROLE_DENIED',
      'Only school admin, teacher, and parent accounts may register a push device',
    );
  }
}

export async function registerPushDevice(
  client: PoolClient,
  input: {
    accountId: string;
    sessionId: string;
    endpoint: string;
    p256dh: string;
    auth: string;
    userAgent?: string | null;
  },
): Promise<PushDevicePublic> {
  await assertPushRecipientRole(client, input.accountId);
  const endpoint = parsePushEndpoint(input.endpoint).toString();
  const p256dh = input.p256dh.trim();
  const auth = input.auth.trim();
  if (p256dh.length < 16 || p256dh.length > 512 || auth.length < 8 || auth.length > 512) {
    throw new TenantAccessError('PUSH_KEYS_INVALID', 'Push subscription keys are invalid');
  }
  const userAgent = input.userAgent?.trim().slice(0, 200) || null;
  const existing = await client.query<{ id: string; account_id: string }>(
    `SELECT id, account_id FROM push_devices WHERE endpoint = $1`,
    [endpoint],
  );
  if (existing.rows[0] && existing.rows[0].account_id !== input.accountId) {
    throw new TenantAccessError('PUSH_ENDPOINT_TAKEN', 'This device is already registered');
  }
  const id = existing.rows[0]?.id ?? newId();
  await client.query(
    `INSERT INTO push_devices (id, account_id, session_id, endpoint, p256dh, auth, user_agent)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (endpoint) DO UPDATE SET
       account_id = EXCLUDED.account_id,
       session_id = EXCLUDED.session_id,
       p256dh = EXCLUDED.p256dh,
       auth = EXCLUDED.auth,
       user_agent = EXCLUDED.user_agent`,
    [id, input.accountId, input.sessionId, endpoint, p256dh, auth, userAgent],
  );
  const row = await client.query(`SELECT * FROM push_devices WHERE id = $1`, [id]);
  return mapDevice(row.rows[0] as Record<string, unknown>);
}

export async function listPushDevices(
  client: PoolClient,
  accountId: string,
): Promise<PushDevicePublic[]> {
  const rows = await client.query(
    `SELECT * FROM push_devices WHERE account_id = $1 ORDER BY created_at DESC`,
    [accountId],
  );
  return rows.rows.map((r) => mapDevice(r as Record<string, unknown>));
}

export async function deletePushDevice(
  client: PoolClient,
  accountId: string,
  deviceId: string,
): Promise<void> {
  const result = await client.query(
    `DELETE FROM push_devices WHERE id = $1 AND account_id = $2`,
    [deviceId, accountId],
  );
  if (!result.rowCount) {
    throw new TenantAccessError('PUSH_DEVICE_NOT_FOUND', 'Push device not found');
  }
}

export async function revokePushDevicesForSession(
  client: PoolClient,
  sessionTokenHash: string,
): Promise<void> {
  await client.query(
    `DELETE FROM push_devices d
     USING school_sessions s
     WHERE d.session_id = s.id AND s.token_hash = $1`,
    [sessionTokenHash],
  );
}

export async function revokePushDevicesForAccount(client: PoolClient, accountId: string): Promise<void> {
  await client.query(`DELETE FROM push_devices WHERE account_id = $1`, [accountId]);
}

export async function enqueuePushOutbox(
  client: PoolClient,
  input: { accountId: string; kind: string },
): Promise<number> {
  const title = genericPushTitle(input.kind);
  const href = PUSH_GENERIC_HREF;
  assertGenericPushPayload({ title, href });
  const devices = await client.query<{ id: string }>(
    `SELECT id FROM push_devices WHERE account_id = $1`,
    [input.accountId],
  );
  if (devices.rowCount === 0) return 0;
  let count = 0;
  for (const device of devices.rows) {
    await client.query(
      `INSERT INTO push_outbox (id, account_id, device_id, title, href, kind)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [newId(), input.accountId, device.id, title, href, input.kind],
    );
    count += 1;
  }
  return count;
}

export async function listPushOutbox(
  client: PoolClient,
  accountId: string,
  limit = 50,
): Promise<PushOutboxPublic[]> {
  const rows = await client.query(
    `SELECT id, title, href, kind, created_at
     FROM push_outbox
     WHERE account_id = $1
     ORDER BY created_at DESC
     LIMIT $2`,
    [accountId, Math.min(50, Math.max(1, limit))],
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    href: String(r.href),
    kind: String(r.kind),
    createdAt: new Date(String(r.created_at)).toISOString(),
  }));
}

function mapDevice(r: Record<string, unknown>): PushDevicePublic {
  let endpointHost = 'unknown';
  try {
    endpointHost = new URL(String(r.endpoint)).host;
  } catch {
    endpointHost = 'unknown';
  }
  return {
    id: String(r.id),
    createdAt: new Date(String(r.created_at)).toISOString(),
    userAgent: r.user_agent == null ? null : String(r.user_agent),
    endpointHost,
  };
}
