import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';
import { createInAppNotification } from './messaging.js';
import { staffProfileForAccount } from './staff.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const CODE_RE = /^[A-Za-z0-9._-]{2,16}$/;

export type LeaveType = {
  id: string;
  code: string;
  name: string;
  entitlementDaysPerYear: number;
  active: boolean;
};

export type LeaveRequest = {
  id: string;
  staffProfileId: string;
  staffName: string;
  leaveTypeId: string;
  leaveTypeName: string;
  startsOn: string;
  endsOn: string;
  days: number;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  requestedBy: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  canDecide: boolean;
};

export type LeaveBalance = {
  staffProfileId: string;
  staffName: string;
  leaveTypeId: string;
  leaveTypeName: string;
  year: number;
  entitlementDays: number;
  approvedDays: number;
  remainingDays: number;
};

export type LeaveHistoryEvent = {
  action: string;
  detail: string | null;
  at: string;
  actorAccountId: string;
};

function requireUuid(value: string, field: string): string {
  if (!UUID_RE.test(value)) throw new TenantAccessError('VALIDATION_ERROR', `${field} is invalid`);
  return value;
}

function requireDate(value: string, field: string): string {
  const d = String(value ?? '').trim();
  if (!ISO_DATE.test(d)) throw new TenantAccessError('VALIDATION_ERROR', `${field} must be YYYY-MM-DD`);
  return d;
}

function isoDate(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

function isoTs(v: unknown): string | null {
  if (v == null) return null;
  return new Date(String(v)).toISOString();
}

/** Inclusive calendar days. Working-day calendars are not specified for L5. */
export function leaveInclusiveDays(startsOn: string, endsOn: string): number {
  const a = Date.parse(`${startsOn}T00:00:00Z`);
  const b = Date.parse(`${endsOn}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) {
    throw new TenantAccessError('VALIDATION_ERROR', 'endsOn must be on or after startsOn');
  }
  return Math.floor((b - a) / 86_400_000) + 1;
}

async function audit(
  client: PoolClient,
  accountId: string,
  action: string,
  entityId: string,
  summary: string,
): Promise<void> {
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,$3,'leave_request',$4,$5)`,
    [newId(), accountId, action, entityId, summary],
  );
}

async function addEvent(
  client: PoolClient,
  requestId: string,
  accountId: string,
  action: 'apply' | 'approve' | 'reject',
  detail?: string,
): Promise<void> {
  await client.query(
    `INSERT INTO leave_request_events (id, leave_request_id, actor_account_id, action, detail)
     VALUES ($1,$2,$3,$4,$5)`,
    [newId(), requestId, accountId, action, detail ?? null],
  );
}

async function requireAdmin(client: PoolClient, accountId: string): Promise<void> {
  if (!(await accountHasRole(client, accountId, 'school_admin'))) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
  }
}

async function requireStaffActor(client: PoolClient, accountId: string) {
  const staff = await staffProfileForAccount(client, accountId);
  if (!staff) {
    throw new TenantAccessError('PORTAL_STAFF_REQUIRED', 'A staff directory profile is required');
  }
  if (staff.employmentStatus !== 'active') {
    throw new TenantAccessError('LEAVE_STAFF_INACTIVE', 'Only active staff may apply for leave');
  }
  return staff;
}

function mapType(r: Record<string, unknown>): LeaveType {
  return {
    id: String(r.id),
    code: String(r.code),
    name: String(r.name),
    entitlementDaysPerYear: Number(r.entitlement_days_per_year),
    active: Boolean(r.active),
  };
}

const REQ_SQL = `
  SELECT r.*, s.given_name, s.family_name, t.name AS type_name
  FROM leave_requests r
  JOIN staff_profiles s ON s.id = r.staff_profile_id
  JOIN leave_types t ON t.id = r.leave_type_id
`;

function mapRequest(r: Record<string, unknown>, admin: boolean): LeaveRequest {
  return {
    id: String(r.id),
    staffProfileId: String(r.staff_profile_id),
    staffName: `${r.given_name} ${r.family_name}`.trim(),
    leaveTypeId: String(r.leave_type_id),
    leaveTypeName: String(r.type_name),
    startsOn: isoDate(r.starts_on),
    endsOn: isoDate(r.ends_on),
    days: Number(r.days),
    reason: String(r.reason),
    status: String(r.status) as LeaveRequest['status'],
    requestedBy: String(r.requested_by),
    decidedBy: r.decided_by ? String(r.decided_by) : null,
    decidedAt: isoTs(r.decided_at),
    decisionNote: r.decision_note ? String(r.decision_note) : null,
    createdAt: isoTs(r.created_at) ?? '',
    canDecide: admin && String(r.status) === 'pending',
  };
}

export async function listLeaveTypes(
  client: PoolClient,
  accountId: string,
): Promise<LeaveType[]> {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  const staff = await staffProfileForAccount(client, accountId);
  if (!admin && !staff) throw new TenantAccessError('ROLE_REQUIRED', 'staff profile or school_admin required');
  const rows = admin
    ? await client.query(`SELECT * FROM leave_types ORDER BY name`)
    : await client.query(`SELECT * FROM leave_types WHERE active = TRUE ORDER BY name`);
  return rows.rows.map((r) => mapType(r as Record<string, unknown>));
}

export async function createLeaveType(
  client: PoolClient,
  accountId: string,
  input: { code: string; name: string; entitlementDaysPerYear: number },
): Promise<LeaveType> {
  await requireAdmin(client, accountId);
  const code = String(input.code ?? '').trim();
  if (!CODE_RE.test(code)) {
    throw new TenantAccessError('VALIDATION_ERROR', 'code must be 2–16 letters, numbers, dot, dash or underscore');
  }
  const name = String(input.name ?? '').trim();
  if (name.length < 2 || name.length > 80) {
    throw new TenantAccessError('VALIDATION_ERROR', 'name is required');
  }
  const days = Number(input.entitlementDaysPerYear);
  if (!Number.isInteger(days) || days < 0 || days > 366) {
    throw new TenantAccessError('VALIDATION_ERROR', 'entitlementDaysPerYear must be 0–366');
  }
  const id = newId();
  try {
    await client.query(
      `INSERT INTO leave_types (id, code, name, entitlement_days_per_year, created_by)
       VALUES ($1,$2,$3,$4,$5)`,
      [id, code, name, days, accountId],
    );
  } catch (err) {
    const codeName = (err as { code?: string }).code;
    if (codeName === '23505') throw new TenantAccessError('LEAVE_TYPE_TAKEN', 'Leave type code already exists');
    throw err;
  }
  await audit(client, accountId, 'leave.type.create', id, `Leave type ${code} (${days} days/year)`);
  const row = await client.query(`SELECT * FROM leave_types WHERE id = $1`, [id]);
  return mapType(row.rows[0] as Record<string, unknown>);
}

export async function patchLeaveType(
  client: PoolClient,
  accountId: string,
  typeId: string,
  input: { name?: string; entitlementDaysPerYear?: number; active?: boolean },
): Promise<LeaveType> {
  await requireAdmin(client, accountId);
  const id = requireUuid(typeId, 'typeId');
  const cur = await client.query(`SELECT * FROM leave_types WHERE id = $1`, [id]);
  if (!cur.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Leave type not found');
  const name =
    input.name === undefined ? String(cur.rows[0].name) : String(input.name).trim();
  if (name.length < 2 || name.length > 80) {
    throw new TenantAccessError('VALIDATION_ERROR', 'name is required');
  }
  const days =
    input.entitlementDaysPerYear === undefined
      ? Number(cur.rows[0].entitlement_days_per_year)
      : Number(input.entitlementDaysPerYear);
  if (!Number.isInteger(days) || days < 0 || days > 366) {
    throw new TenantAccessError('VALIDATION_ERROR', 'entitlementDaysPerYear must be 0–366');
  }
  const active = input.active === undefined ? Boolean(cur.rows[0].active) : Boolean(input.active);
  await client.query(
    `UPDATE leave_types SET name = $2, entitlement_days_per_year = $3, active = $4 WHERE id = $1`,
    [id, name, days, active],
  );
  await audit(client, accountId, 'leave.type.patch', id, `Leave type ${name} days=${days} active=${active}`);
  const row = await client.query(`SELECT * FROM leave_types WHERE id = $1`, [id]);
  return mapType(row.rows[0] as Record<string, unknown>);
}

async function approvedDays(
  client: PoolClient,
  staffProfileId: string,
  typeId: string,
  year: number,
): Promise<number> {
  const row = await client.query(
    `SELECT coalesce(sum(days),0)::int AS n FROM leave_requests
     WHERE staff_profile_id = $1 AND leave_type_id = $2 AND status = 'approved'
       AND extract(year FROM starts_on)::int = $3`,
    [staffProfileId, typeId, year],
  );
  return Number(row.rows[0]?.n ?? 0);
}

async function assertNoOverlap(
  client: PoolClient,
  staffProfileId: string,
  startsOn: string,
  endsOn: string,
  exceptId?: string,
): Promise<void> {
  const row = await client.query(
    `SELECT id FROM leave_requests
     WHERE staff_profile_id = $1
       AND status IN ('pending', 'approved')
       AND daterange(starts_on, ends_on, '[]') && daterange($2::date, $3::date, '[]')
       AND ($4::uuid IS NULL OR id <> $4)`,
    [staffProfileId, startsOn, endsOn, exceptId ?? null],
  );
  if (row.rows[0]) {
    throw new TenantAccessError('LEAVE_OVERLAP', 'This staff member already has leave covering those dates');
  }
}

export async function listLeaveRequests(
  client: PoolClient,
  accountId: string,
): Promise<LeaveRequest[]> {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  if (admin) {
    const rows = await client.query(`${REQ_SQL} ORDER BY r.created_at DESC LIMIT 200`);
    return rows.rows.map((r) => mapRequest(r as Record<string, unknown>, true));
  }
  const staff = await requireStaffActor(client, accountId);
  const rows = await client.query(
    `${REQ_SQL} WHERE r.staff_profile_id = $1 ORDER BY r.created_at DESC LIMIT 200`,
    [staff.id],
  );
  return rows.rows.map((r) => mapRequest(r as Record<string, unknown>, false));
}

export async function getLeaveRequest(
  client: PoolClient,
  accountId: string,
  requestId: string,
): Promise<{ request: LeaveRequest; history: LeaveHistoryEvent[] }> {
  const id = requireUuid(requestId, 'requestId');
  const admin = await accountHasRole(client, accountId, 'school_admin');
  const row = await client.query(`${REQ_SQL} WHERE r.id = $1`, [id]);
  if (!row.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Leave request not found');
  if (!admin) {
    const staff = await requireStaffActor(client, accountId);
    if (String(row.rows[0].staff_profile_id) !== staff.id) {
      throw new TenantAccessError('LEAVE_FORBIDDEN', 'Not your leave request');
    }
  }
  const events = await client.query(
    `SELECT action, detail, created_at, actor_account_id
     FROM leave_request_events WHERE leave_request_id = $1 ORDER BY created_at ASC`,
    [id],
  );
  return {
    request: mapRequest(row.rows[0] as Record<string, unknown>, admin),
    history: events.rows.map((e) => ({
      action: String(e.action),
      detail: e.detail ? String(e.detail) : null,
      at: isoTs(e.created_at) ?? '',
      actorAccountId: String(e.actor_account_id),
    })),
  };
}

export async function createLeaveRequest(
  client: PoolClient,
  accountId: string,
  input: { leaveTypeId: string; startsOn: string; endsOn: string; reason: string },
): Promise<LeaveRequest> {
  const staff = await requireStaffActor(client, accountId);
  const typeId = requireUuid(input.leaveTypeId, 'leaveTypeId');
  const startsOn = requireDate(input.startsOn, 'startsOn');
  const endsOn = requireDate(input.endsOn, 'endsOn');
  const days = leaveInclusiveDays(startsOn, endsOn);
  const reason = String(input.reason ?? '').trim();
  if (reason.length < 2 || reason.length > 800) {
    throw new TenantAccessError('VALIDATION_ERROR', 'reason is required');
  }
  const type = await client.query(`SELECT * FROM leave_types WHERE id = $1`, [typeId]);
  if (!type.rows[0] || !type.rows[0].active) {
    throw new TenantAccessError('LEAVE_TYPE_INACTIVE', 'Leave type is not available');
  }
  const year = Number(startsOn.slice(0, 4));
  const used = await approvedDays(client, staff.id, typeId, year);
  const entitlement = Number(type.rows[0].entitlement_days_per_year);
  if (used + days > entitlement) {
    throw new TenantAccessError(
      'LEAVE_BALANCE',
      `Not enough remaining days (${entitlement - used} left of ${entitlement} for ${year})`,
    );
  }
  await assertNoOverlap(client, staff.id, startsOn, endsOn);
  const id = newId();
  await client.query(
    `INSERT INTO leave_requests (
       id, staff_profile_id, leave_type_id, starts_on, ends_on, days, reason, status, requested_by
     ) VALUES ($1,$2,$3,$4::date,$5::date,$6,$7,'pending',$8)`,
    [id, staff.id, typeId, startsOn, endsOn, days, reason, accountId],
  );
  await addEvent(client, id, accountId, 'apply', `${days} day(s) ${startsOn}–${endsOn}`);
  await audit(
    client,
    accountId,
    'leave.request.apply',
    id,
    `${staff.givenName} ${staff.familyName} ${days}d ${startsOn}–${endsOn}`,
  );
  const admins = await client.query(
    `SELECT a.id FROM school_accounts a
     JOIN account_roles r ON r.account_id = a.id AND r.role_id = 'school_admin'
     WHERE a.status = 'active' AND a.id <> $1`,
    [accountId],
  );
  for (const a of admins.rows) {
    await createInAppNotification(client, {
      accountId: String(a.id),
      kind: 'system',
      title: 'Leave application',
      body: `${staff.givenName} ${staff.familyName} requested ${days} day(s) ${startsOn}–${endsOn}.`,
      href: '/app/hr-leave',
      sourceType: 'leave_request',
      sourceId: id,
    });
  }
  const loaded = await client.query(`${REQ_SQL} WHERE r.id = $1`, [id]);
  return mapRequest(loaded.rows[0] as Record<string, unknown>, false);
}

export async function decideLeaveRequest(
  client: PoolClient,
  accountId: string,
  requestId: string,
  status: 'approved' | 'rejected',
  note?: string,
): Promise<LeaveRequest> {
  await requireAdmin(client, accountId);
  const id = requireUuid(requestId, 'requestId');
  const cur = await client.query(`${REQ_SQL} WHERE r.id = $1`, [id]);
  if (!cur.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Leave request not found');
  if (String(cur.rows[0].status) !== 'pending') {
    throw new TenantAccessError('LEAVE_STATUS', 'Only a pending request can be decided');
  }
  const decisionNote = note ? String(note).trim().slice(0, 800) : null;
  if (status === 'approved') {
    const staffId = String(cur.rows[0].staff_profile_id);
    const typeId = String(cur.rows[0].leave_type_id);
    const startsOn = isoDate(cur.rows[0].starts_on);
    const year = Number(startsOn.slice(0, 4));
    const entitlement = Number(
      (await client.query(`SELECT entitlement_days_per_year FROM leave_types WHERE id = $1`, [typeId])).rows[0]
        ?.entitlement_days_per_year ?? 0,
    );
    const used = await approvedDays(client, staffId, typeId, year);
    const days = Number(cur.rows[0].days);
    if (used + days > entitlement) {
      throw new TenantAccessError('LEAVE_BALANCE', 'Not enough remaining days to approve');
    }
    await assertNoOverlap(client, staffId, startsOn, isoDate(cur.rows[0].ends_on), id);
  }
  await client.query(
    `UPDATE leave_requests
     SET status = $2, decided_by = $3, decided_at = now(), decision_note = $4
     WHERE id = $1`,
    [id, status, accountId, decisionNote],
  );
  await addEvent(client, id, accountId, status === 'approved' ? 'approve' : 'reject', decisionNote ?? undefined);
  await audit(client, accountId, `leave.request.${status}`, id, status);
  await createInAppNotification(client, {
    accountId: String(cur.rows[0].requested_by),
    kind: 'system',
    title: `Leave ${status}`,
    body: `Your leave ${isoDate(cur.rows[0].starts_on)}–${isoDate(cur.rows[0].ends_on)} is ${status}.`,
    href: '/app/hr-leave',
    sourceType: 'leave_request',
    sourceId: id,
  });
  const loaded = await client.query(`${REQ_SQL} WHERE r.id = $1`, [id]);
  return mapRequest(loaded.rows[0] as Record<string, unknown>, true);
}

export async function listLeaveBalances(
  client: PoolClient,
  accountId: string,
  staffProfileId?: string,
): Promise<LeaveBalance[]> {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  let staffIds: string[] = [];
  if (admin) {
    if (staffProfileId) {
      staffIds = [requireUuid(staffProfileId, 'staffProfileId')];
    } else {
      const all = await client.query(
        `SELECT id FROM staff_profiles WHERE employment_status = 'active' LIMIT 300`,
      );
      staffIds = all.rows.map((r) => String(r.id));
    }
  } else {
    const staff = await requireStaffActor(client, accountId);
    staffIds = [staff.id];
  }
  if (staffIds.length === 0) return [];
  const year = new Date().getUTCFullYear();
  const types = await client.query(`SELECT * FROM leave_types WHERE active = TRUE ORDER BY name`);
  const names = await client.query(
    `SELECT id, given_name, family_name FROM staff_profiles WHERE id = ANY($1::uuid[])`,
    [staffIds],
  );
  const nameBy = new Map(
    names.rows.map((r) => [String(r.id), `${r.given_name} ${r.family_name}`.trim()]),
  );
  const out: LeaveBalance[] = [];
  for (const sid of staffIds) {
    for (const t of types.rows) {
      const typeId = String(t.id);
      const used = await approvedDays(client, sid, typeId, year);
      const entitlement = Number(t.entitlement_days_per_year);
      out.push({
        staffProfileId: sid,
        staffName: nameBy.get(sid) ?? sid,
        leaveTypeId: typeId,
        leaveTypeName: String(t.name),
        year,
        entitlementDays: entitlement,
        approvedDays: used,
        remainingDays: Math.max(0, entitlement - used),
      });
    }
  }
  return out;
}
