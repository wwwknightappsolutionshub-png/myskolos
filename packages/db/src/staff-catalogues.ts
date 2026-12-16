import type { PoolClient } from 'pg';
import { randomUUID } from 'node:crypto';
import { accountHasRole } from './school-setup.js';
import { TenantAccessError } from './errors.js';

function requireAdmin(client: PoolClient, accountId: string) {
  return accountHasRole(client, accountId, 'school_admin').then((ok) => {
    if (!ok) throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
  });
}

export async function listStaffDepartments(client: PoolClient, accountId: string) {
  await requireAdmin(client, accountId);
  const rows = await client.query(
    `SELECT d.id, d.name, d.description, d.active,
            count(sp.id) FILTER (WHERE sp.employment_status = 'active')::int AS member_count
     FROM staff_departments d
     LEFT JOIN staff_profiles sp ON sp.department_id = d.id
     GROUP BY d.id
     ORDER BY d.name`,
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    description: String(r.description ?? ''),
    active: Boolean(r.active),
    memberCount: Number(r.member_count ?? 0),
  }));
}

export async function listEmploymentTypes(client: PoolClient, accountId: string) {
  await requireAdmin(client, accountId);
  const rows = await client.query(
    `SELECT t.id, t.code, t.name, t.description, t.active,
            count(sp.id) FILTER (WHERE sp.employment_status = 'active')::int AS member_count
     FROM employment_types t
     LEFT JOIN staff_profiles sp ON sp.employment_type_id = t.id
     GROUP BY t.id
     ORDER BY t.name`,
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    code: String(r.code),
    name: String(r.name),
    description: String(r.description ?? ''),
    active: Boolean(r.active),
    memberCount: Number(r.member_count ?? 0),
  }));
}

export async function listStaffGroups(client: PoolClient, accountId: string) {
  await requireAdmin(client, accountId);
  const rows = await client.query(
    `SELECT g.id, g.name, g.description, g.active,
            count(m.staff_profile_id)::int AS member_count
     FROM staff_groups g
     LEFT JOIN staff_group_members m ON m.staff_group_id = g.id
     GROUP BY g.id
     ORDER BY g.name`,
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    description: String(r.description ?? ''),
    active: Boolean(r.active),
    memberCount: Number(r.member_count ?? 0),
  }));
}

export async function upsertStaffDepartment(
  client: PoolClient,
  accountId: string,
  input: { id?: string | null; name: string; description?: string; active?: boolean },
) {
  await requireAdmin(client, accountId);
  const name = input.name.trim();
  if (!name) throw new TenantAccessError('INVALID', 'name required');
  const id = input.id?.trim() || randomUUID();
  await client.query(
    `INSERT INTO staff_departments (id, name, description, active, updated_at)
     VALUES ($1,$2,$3,coalesce($4, true), now())
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name,
       description = EXCLUDED.description,
       active = EXCLUDED.active,
       updated_at = now()`,
    [id, name, input.description?.trim() ?? '', input.active ?? true],
  );
  return { id, name };
}

export async function upsertEmploymentType(
  client: PoolClient,
  accountId: string,
  input: { id?: string | null; code: string; name: string; description?: string; active?: boolean },
) {
  await requireAdmin(client, accountId);
  const code = input.code.trim().toLowerCase();
  const name = input.name.trim();
  if (!code || !name) throw new TenantAccessError('INVALID', 'code and name required');
  const id = input.id?.trim() || randomUUID();
  await client.query(
    `INSERT INTO employment_types (id, code, name, description, active, updated_at)
     VALUES ($1,$2,$3,$4,coalesce($5, true), now())
     ON CONFLICT (id) DO UPDATE SET
       code = EXCLUDED.code,
       name = EXCLUDED.name,
       description = EXCLUDED.description,
       active = EXCLUDED.active,
       updated_at = now()`,
    [id, code, name, input.description?.trim() ?? '', input.active ?? true],
  );
  return { id, code, name };
}

export async function upsertStaffGroup(
  client: PoolClient,
  accountId: string,
  input: { id?: string | null; name: string; description?: string; active?: boolean },
) {
  await requireAdmin(client, accountId);
  const name = input.name.trim();
  if (!name) throw new TenantAccessError('INVALID', 'name required');
  const id = input.id?.trim() || randomUUID();
  await client.query(
    `INSERT INTO staff_groups (id, name, description, active, updated_at)
     VALUES ($1,$2,$3,coalesce($4, true), now())
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name,
       description = EXCLUDED.description,
       active = EXCLUDED.active,
       updated_at = now()`,
    [id, name, input.description?.trim() ?? '', input.active ?? true],
  );
  return { id, name };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function requireUuid(value: string, field: string): string {
  if (!UUID_RE.test(value)) throw new TenantAccessError('INVALID', `${field} is invalid`);
  return value;
}

/** School administrator places one staff profile on a department, employment type, and groups. */
export async function assignStaffCatalogue(
  client: PoolClient,
  accountId: string,
  input: {
    staffProfileId: string;
    departmentId?: string | null;
    employmentTypeId?: string | null;
    groupIds?: string[];
  },
) {
  await requireAdmin(client, accountId);
  const staffProfileId = requireUuid(input.staffProfileId, 'staffProfileId');
  const staff = await client.query(`SELECT id FROM staff_profiles WHERE id = $1`, [staffProfileId]);
  if (!staff.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Staff profile not found');

  let departmentId: string | null = null;
  if (input.departmentId) {
    departmentId = requireUuid(input.departmentId, 'departmentId');
    const row = await client.query(`SELECT id FROM staff_departments WHERE id = $1`, [departmentId]);
    if (!row.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Department not found');
  }
  let employmentTypeId: string | null = null;
  if (input.employmentTypeId) {
    employmentTypeId = requireUuid(input.employmentTypeId, 'employmentTypeId');
    const row = await client.query(`SELECT id FROM employment_types WHERE id = $1`, [employmentTypeId]);
    if (!row.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Employment type not found');
  }
  const groupIds = (input.groupIds ?? []).map((id) => requireUuid(id, 'groupId'));
  if (groupIds.length) {
    const found = await client.query(`SELECT id FROM staff_groups WHERE id = ANY($1::uuid[])`, [groupIds]);
    if (found.rows.length !== groupIds.length) {
      throw new TenantAccessError('NOT_FOUND', 'Staff group not found');
    }
  }

  await client.query(
    `UPDATE staff_profiles SET department_id = $2, employment_type_id = $3 WHERE id = $1`,
    [staffProfileId, departmentId, employmentTypeId],
  );
  await client.query(`DELETE FROM staff_group_members WHERE staff_profile_id = $1`, [staffProfileId]);
  for (const groupId of groupIds) {
    await client.query(
      `INSERT INTO staff_group_members (staff_group_id, staff_profile_id) VALUES ($1, $2)`,
      [groupId, staffProfileId],
    );
  }
  return { staffProfileId, departmentId, employmentTypeId, groupIds };
}