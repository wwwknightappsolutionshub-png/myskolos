import { randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { hashToken } from './provisioning.js';
import { normalizeWhatsApp } from './transport.js';

const GATE_TTL_MS = 30 * 60 * 1000;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type GateKind = 'driver' | 'bus_coordinator' | 'parent';

function digitsOnly(value: string): string {
  return value.replace(/[^0-9]/g, '');
}

function last10(value: string): string {
  const d = digitsOnly(value);
  return d.length <= 10 ? d : d.slice(-10);
}

async function audit(
  client: PoolClient,
  accountId: string | null,
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
): Promise<void> {
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [newId(), accountId, action, entityType, entityId, summary.slice(0, 240)],
  );
}

export async function createParentGateSession(client: PoolClient) {
  const token = randomBytes(32).toString('base64url');
  const id = newId();
  const expiresAt = new Date(Date.now() + GATE_TTL_MS);
  await client.query(
    `INSERT INTO transport_gate_sessions (id, token_hash, kind, account_id, display_name, expires_at)
     VALUES ($1,$2,'parent',NULL,'Parent / guardian',$3)`,
    [id, hashToken(token), expiresAt.toISOString()],
  );
  return { token, expiresAt: expiresAt.toISOString(), kind: 'parent' as const };
}

export async function identifyGateStaff(
  client: PoolClient,
  input: { kind: 'driver' | 'bus_coordinator'; uin?: string | undefined; phone?: string | undefined },
) {
  const uin = (input.uin ?? '').trim();
  const phoneRaw = (input.phone ?? '').trim();
  if (!uin && !phoneRaw) {
    throw new TenantAccessError('VALIDATION_ERROR', 'UIN or phone number is required');
  }
  let phoneDigits = '';
  if (phoneRaw) {
    try {
      phoneDigits = last10(normalizeWhatsApp(phoneRaw));
    } catch {
      phoneDigits = last10(phoneRaw);
    }
    if (phoneDigits.length < 8) {
      throw new TenantAccessError('VALIDATION_ERROR', 'Phone number is invalid');
    }
  }
  const rows = await client.query(
    `SELECT a.id AS account_id, a.display_name, r.role_id, d.id AS driver_id, s.staff_number
     FROM school_accounts a
     JOIN account_roles r ON r.account_id = a.id
     LEFT JOIN transport_drivers d ON d.account_id = a.id
     LEFT JOIN staff_profiles s ON s.account_id = a.id
     WHERE a.status = 'active'
       AND r.role_id = $1
       AND (
         ($2 <> '' AND s.staff_number IS NOT NULL AND lower(trim(s.staff_number)) = lower($2))
         OR (
           $3 <> '' AND (
             right(regexp_replace(coalesce(d.whatsapp_number, ''), '[^0-9]', '', 'g'), 10) = $3
             OR right(regexp_replace(coalesce(a.phone_e164, ''), '[^0-9]', '', 'g'), 10) = $3
           )
         )
       )
     LIMIT 2`,
    [input.kind, uin, phoneDigits],
  );
  if (rows.rows.length !== 1) {
    throw new TenantAccessError('GATE_UNKNOWN', 'Oooops, you are not yet our team member');
  }
  const row = rows.rows[0] as Record<string, unknown>;
  const accountId = String(row.account_id);
  const displayName = String(row.display_name);
  const signedInToday = await isSignedInToday(client, accountId, String(row.driver_id ?? ''));
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + GATE_TTL_MS);
  await client.query(
    `INSERT INTO transport_gate_sessions (id, token_hash, kind, account_id, display_name, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [newId(), hashToken(token), input.kind, accountId, displayName.slice(0, 160), expiresAt.toISOString()],
  );
  await audit(client, accountId, 'transport.gate.identify', 'school_account', accountId, input.kind);
  return {
    token,
    expiresAt: expiresAt.toISOString(),
    kind: input.kind,
    displayName,
    signedInToday,
  };
}

async function isSignedInToday(client: PoolClient, accountId: string, driverId: string) {
  const row = await client.query(
    `SELECT kind FROM (
        SELECT c.kind, c.created_at
        FROM transport_gate_clocks c
        WHERE c.account_id = $1
        UNION ALL
        SELECT d.kind, d.created_at
        FROM transport_driver_clocks d
        WHERE $2 <> '' AND d.driver_id = $2::uuid
      ) x
      WHERE x.created_at::date = CURRENT_DATE
      ORDER BY x.created_at DESC
      LIMIT 1`,
    [accountId, UUID_RE.test(driverId) ? driverId : ''],
  );
  return String(row.rows[0]?.kind ?? '') === 'clock_in';
}

export async function requireGateSession(
  client: PoolClient,
  token: string,
  kinds?: GateKind[] | undefined,
) {
  const raw = token.trim();
  if (raw.length < 16) throw new TenantAccessError('GATE_SESSION', 'Gate session required');
  const found = await client.query(
    `SELECT id, kind, account_id, display_name
     FROM transport_gate_sessions
     WHERE token_hash = $1 AND expires_at > now()`,
    [hashToken(raw)],
  );
  if (!found.rows[0]) throw new TenantAccessError('GATE_SESSION', 'Gate session expired');
  const kind = String(found.rows[0].kind) as GateKind;
  if (kinds && !kinds.includes(kind)) {
    throw new TenantAccessError('GATE_FORBIDDEN', 'Not allowed');
  }
  return {
    id: String(found.rows[0].id),
    kind,
    accountId: found.rows[0].account_id == null ? null : String(found.rows[0].account_id),
    displayName: String(found.rows[0].display_name),
  };
}

export async function clockGateStaff(client: PoolClient, token: string, kind: 'clock_in' | 'clock_out') {
  const session = await requireGateSession(client, token, ['driver', 'bus_coordinator']);
  if (!session.accountId) throw new TenantAccessError('GATE_FORBIDDEN', 'Not allowed');
  const driver = await client.query(`SELECT id FROM transport_drivers WHERE account_id = $1`, [
    session.accountId,
  ]);
  const driverId = driver.rows[0] ? String(driver.rows[0].id) : '';
  const signedInToday = await isSignedInToday(client, session.accountId, driverId);
  if (kind === 'clock_in' && signedInToday) {
    throw new TenantAccessError('ALREADY_CLOCKED_IN', 'Already signed in today');
  }
  if (kind === 'clock_out' && !signedInToday) {
    throw new TenantAccessError('CLOCK_IN_REQUIRED', 'Sign in first');
  }
  await client.query(
    `INSERT INTO transport_gate_clocks (id, account_id, kind) VALUES ($1,$2,$3)`,
    [newId(), session.accountId, kind],
  );
  if (driverId) {
    await client.query(
      `INSERT INTO transport_driver_clocks (id, driver_id, kind, source) VALUES ($1,$2,$3,'scan')`,
      [newId(), driverId, kind],
    );
  }
  await audit(
    client,
    session.accountId,
    kind === 'clock_in' ? 'transport.gate.clock_in' : 'transport.gate.clock_out',
    'school_account',
    session.accountId,
    session.displayName,
  );
  const today = await gateTodayList(client, session.accountId, session.kind);
  return { displayName: session.displayName, kind, today };
}

export async function gateTodayList(client: PoolClient, accountId: string, kind: GateKind) {
  const params: string[] = [];
  let where = '';
  if (kind === 'driver') {
    params.push(accountId);
    where = `WHERE d.account_id = $1`;
  }
  const rows = await client.query(
    `SELECT r.id, r.name, r.pickup_time, r.dropoff_time, d.full_name AS driver_name,
            (SELECT count(*)::int FROM transport_route_students rs WHERE rs.route_id = r.id) AS student_count
     FROM transport_routes r
     LEFT JOIN transport_drivers d ON d.id = r.driver_id
     ${where}
     ORDER BY r.name`,
    params,
  );
  return rows.rows.map((r) => ({
    routeId: String(r.id),
    name: String(r.name),
    driverName: r.driver_name == null ? null : String(r.driver_name),
    pickupTime: String(r.pickup_time),
    dropoffTime: String(r.dropoff_time),
    studentCount: Number(r.student_count ?? 0),
  }));
}

export async function recordGateStudentAction(
  client: PoolClient,
  token: string,
  input: { studentName: string; action: 'onboard' | 'offboard' },
) {
  await requireGateSession(client, token, ['parent']);
  const name = input.studentName.trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 160) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Student name is required');
  }
  if (!/^[\p{L}][\p{L} .'-]*$/u.test(name)) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Student name is invalid');
  }
  const found = await client.query(
    `SELECT id, given_name, family_name
     FROM student_profiles
     WHERE status = 'active'
       AND lower(trim(both from concat_ws(' ', given_name, family_name))) = lower($1)
     LIMIT 2`,
    [name],
  );
  if (found.rows.length !== 1) {
    throw new TenantAccessError('GATE_UNKNOWN', 'Oooops, you are not yet our team member');
  }
  const studentId = String(found.rows[0].id);
  const display = `${found.rows[0].given_name} ${found.rows[0].family_name}`.trim();
  const id = newId();
  await client.query(
    `INSERT INTO transport_gate_student_events (id, student_id, student_name, action)
     VALUES ($1,$2,$3,$4)`,
    [id, studentId, display.slice(0, 160), input.action],
  );
  await audit(client, null, 'transport.gate.student', 'student_profile', studentId, input.action);
  return { studentId, studentName: display, action: input.action };
}
