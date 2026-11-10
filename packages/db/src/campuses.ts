/**
 * SCH-01 campuses and class arms (sections/streams) — school-local only.
 */
import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';

export type CampusStatus = 'active' | 'inactive';
export type ArmStatus = 'active' | 'inactive';

export interface Campus {
  id: string;
  code: string;
  name: string;
  addressLine1: string | null;
  city: string | null;
  stateRegion: string | null;
  countryCode: string;
  status: CampusStatus;
  isDefault: boolean;
}

export interface ClassArm {
  id: string;
  classGroupId: string;
  code: string;
  name: string;
  room: string | null;
  capacity: number | null;
  status: ArmStatus;
}

function mapCampus(r: Record<string, unknown>): Campus {
  return {
    id: String(r.id),
    code: String(r.code),
    name: String(r.name),
    addressLine1: r.address_line1 == null ? null : String(r.address_line1),
    city: r.city == null ? null : String(r.city),
    stateRegion: r.state_region == null ? null : String(r.state_region),
    countryCode: String(r.country_code ?? 'NG'),
    status: r.status === 'inactive' ? 'inactive' : 'active',
    isDefault: Boolean(r.is_default),
  };
}

function mapArm(r: Record<string, unknown>): ClassArm {
  return {
    id: String(r.id),
    classGroupId: String(r.class_group_id),
    code: String(r.code),
    name: String(r.name),
    room: r.room == null ? null : String(r.room),
    capacity: r.capacity == null ? null : Number(r.capacity),
    status: r.status === 'inactive' ? 'inactive' : 'active',
  };
}

export async function listCampuses(client: PoolClient): Promise<Campus[]> {
  const result = await client.query(
    `SELECT id, code, name, address_line1, city, state_region, country_code, status, is_default
     FROM campuses ORDER BY is_default DESC, lower(name) ASC`,
  );
  return result.rows.map((r) => mapCampus(r));
}

export async function getDefaultCampus(client: PoolClient): Promise<Campus | null> {
  const result = await client.query(
    `SELECT id, code, name, address_line1, city, state_region, country_code, status, is_default
     FROM campuses WHERE is_default = true LIMIT 1`,
  );
  return result.rows[0] ? mapCampus(result.rows[0]) : null;
}

export async function createCampus(
  client: PoolClient,
  accountId: string,
  input: {
    code: string;
    name: string;
    addressLine1?: string | null;
    city?: string | null;
    stateRegion?: string | null;
    countryCode?: string;
    isDefault?: boolean;
  },
): Promise<Campus> {
  const code = input.code.trim().toUpperCase();
  const name = input.name.trim();
  if (!code || !name) throw new TenantAccessError('CAMPUS_INVALID', 'code and name required');
  const countryCode = (input.countryCode ?? 'NG').trim().toUpperCase().slice(0, 2) || 'NG';
  const id = newId();
  const makeDefault = Boolean(input.isDefault);
  await client.query('BEGIN');
  try {
    if (makeDefault) {
      await client.query(`UPDATE campuses SET is_default = false WHERE is_default = true`);
    }
    const existing = await client.query(`SELECT count(*)::int AS c FROM campuses`);
    const isFirst = Number(existing.rows[0]?.c ?? 0) === 0;
    await client.query(
      `INSERT INTO campuses (
         id, code, name, address_line1, city, state_region, country_code, status, is_default, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,'active',$8,$9)`,
      [
        id,
        code,
        name,
        input.addressLine1?.trim() || null,
        input.city?.trim() || null,
        input.stateRegion?.trim() || null,
        countryCode,
        makeDefault || isFirst,
        accountId,
      ],
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    if (err instanceof TenantAccessError) throw err;
    throw new TenantAccessError('CAMPUS_DUPLICATE', 'Campus code must be unique');
  }
  const all = await listCampuses(client);
  const created = all.find((c) => c.id === id);
  if (!created) throw new TenantAccessError('CAMPUS_INVALID', 'create failed');
  return created;
}

export async function updateCampus(
  client: PoolClient,
  campusId: string,
  patch: {
    code?: string;
    name?: string;
    addressLine1?: string | null;
    city?: string | null;
    stateRegion?: string | null;
    countryCode?: string;
    status?: CampusStatus;
    isDefault?: boolean;
  },
): Promise<Campus> {
  const existing = await client.query(`SELECT * FROM campuses WHERE id = $1`, [campusId]);
  if (!existing.rows[0]) throw new TenantAccessError('CAMPUS_NOT_FOUND', 'Not found');
  const row = existing.rows[0];
  const code = patch.code !== undefined ? patch.code.trim().toUpperCase() : String(row.code);
  const name = patch.name !== undefined ? patch.name.trim() : String(row.name);
  if (!code || !name) throw new TenantAccessError('CAMPUS_INVALID', 'code and name required');
  const status = patch.status ?? (row.status === 'inactive' ? 'inactive' : 'active');
  if (status === 'inactive' && (row.is_default || patch.isDefault)) {
    throw new TenantAccessError('CAMPUS_DEFAULT_INACTIVE', 'Default campus cannot be inactive');
  }
  if (status === 'inactive') {
    const refs = await client.query(
      `SELECT count(*)::int AS c FROM class_groups WHERE campus_id = $1 AND status = 'active'`,
      [campusId],
    );
    if (Number(refs.rows[0]?.c ?? 0) > 0) {
      throw new TenantAccessError(
        'CAMPUS_IN_USE',
        'Deactivate or reassign active class groups before deactivating campus',
      );
    }
  }
  await client.query('BEGIN');
  try {
    if (patch.isDefault === true) {
      await client.query(`UPDATE campuses SET is_default = false WHERE is_default = true`);
    }
    await client.query(
      `UPDATE campuses SET
         code = $2, name = $3, address_line1 = $4, city = $5, state_region = $6,
         country_code = $7, status = $8,
         is_default = CASE WHEN $9::boolean THEN true ELSE is_default END
       WHERE id = $1`,
      [
        campusId,
        code,
        name,
        patch.addressLine1 !== undefined ? patch.addressLine1?.trim() || null : row.address_line1,
        patch.city !== undefined ? patch.city?.trim() || null : row.city,
        patch.stateRegion !== undefined ? patch.stateRegion?.trim() || null : row.state_region,
        patch.countryCode !== undefined
          ? patch.countryCode.trim().toUpperCase().slice(0, 2)
          : row.country_code,
        status,
        patch.isDefault === true,
      ],
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    if (err instanceof TenantAccessError) throw err;
    throw new TenantAccessError('CAMPUS_DUPLICATE', 'Campus code must be unique');
  }
  const all = await listCampuses(client);
  const updated = all.find((c) => c.id === campusId);
  if (!updated) throw new TenantAccessError('CAMPUS_NOT_FOUND', 'Not found');
  return updated;
}

export async function setDefaultCampus(client: PoolClient, campusId: string): Promise<Campus> {
  return updateCampus(client, campusId, { isDefault: true, status: 'active' });
}

export async function listClassArms(
  client: PoolClient,
  filter?: { classGroupId?: string },
): Promise<ClassArm[]> {
  const params: string[] = [];
  let sql = `SELECT id, class_group_id, code, name, room, capacity, status FROM class_arms`;
  if (filter?.classGroupId) {
    params.push(filter.classGroupId);
    sql += ` WHERE class_group_id = $1`;
  }
  sql += ` ORDER BY lower(code) ASC`;
  const result = await client.query(sql, params);
  return result.rows.map((r) => mapArm(r));
}

export async function createClassArm(
  client: PoolClient,
  accountId: string,
  input: {
    classGroupId: string;
    code: string;
    name: string;
    room?: string | null;
    capacity?: number | null;
  },
): Promise<ClassArm> {
  const code = input.code.trim();
  const name = input.name.trim();
  if (!code || !name) throw new TenantAccessError('ARM_INVALID', 'code and name required');
  if (input.capacity != null && input.capacity <= 0) {
    throw new TenantAccessError('ARM_INVALID', 'capacity must be positive');
  }
  const klass = await client.query(`SELECT id, campus_id FROM class_groups WHERE id = $1`, [
    input.classGroupId,
  ]);
  if (!klass.rows[0]) throw new TenantAccessError('ARM_INVALID', 'class group not found');
  const campus = await client.query(`SELECT status FROM campuses WHERE id = $1`, [
    klass.rows[0].campus_id,
  ]);
  if (!campus.rows[0] || campus.rows[0].status !== 'active') {
    throw new TenantAccessError('ARM_CAMPUS_INACTIVE', 'Campus must be active');
  }
  const id = newId();
  try {
    await client.query(
      `INSERT INTO class_arms (id, class_group_id, code, name, room, capacity, status, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,'active',$7)`,
      [
        id,
        input.classGroupId,
        code,
        name,
        input.room?.trim() || null,
        input.capacity ?? null,
        accountId,
      ],
    );
  } catch {
    throw new TenantAccessError('ARM_DUPLICATE', 'Arm code must be unique within the class');
  }
  const all = await listClassArms(client, { classGroupId: input.classGroupId });
  const created = all.find((a) => a.id === id);
  if (!created) throw new TenantAccessError('ARM_INVALID', 'create failed');
  return created;
}

export async function updateClassArm(
  client: PoolClient,
  armId: string,
  patch: {
    code?: string;
    name?: string;
    room?: string | null;
    capacity?: number | null;
    status?: ArmStatus;
  },
): Promise<ClassArm> {
  const existing = await client.query(`SELECT * FROM class_arms WHERE id = $1`, [armId]);
  if (!existing.rows[0]) throw new TenantAccessError('ARM_NOT_FOUND', 'Not found');
  const row = existing.rows[0];
  const code = patch.code !== undefined ? patch.code.trim() : String(row.code);
  const name = patch.name !== undefined ? patch.name.trim() : String(row.name);
  if (!code || !name) throw new TenantAccessError('ARM_INVALID', 'code and name required');
  if (patch.capacity != null && patch.capacity <= 0) {
    throw new TenantAccessError('ARM_INVALID', 'capacity must be positive');
  }
  try {
    await client.query(
      `UPDATE class_arms SET
         code = $2, name = $3, room = $4, capacity = $5, status = $6
       WHERE id = $1`,
      [
        armId,
        code,
        name,
        patch.room !== undefined ? patch.room?.trim() || null : row.room,
        patch.capacity !== undefined ? patch.capacity : row.capacity,
        patch.status ?? row.status,
      ],
    );
  } catch {
    throw new TenantAccessError('ARM_DUPLICATE', 'Arm code must be unique within the class');
  }
  const all = await listClassArms(client, { classGroupId: String(row.class_group_id) });
  const updated = all.find((a) => a.id === armId);
  if (!updated) throw new TenantAccessError('ARM_NOT_FOUND', 'Not found');
  return updated;
}

/** Delete an arm only when no enrolments or fee catalogue rows reference it. */
export async function deleteClassArm(client: PoolClient, armId: string): Promise<void> {
  const existing = await client.query(`SELECT id FROM class_arms WHERE id = $1`, [armId]);
  if (!existing.rows[0]) throw new TenantAccessError('ARM_NOT_FOUND', 'Not found');
  const deps = await client.query<{ enrolments: string; fees: string }>(
    `SELECT
       (SELECT count(*)::text FROM student_enrolments WHERE class_arm_id = $1) AS enrolments,
       (SELECT count(*)::text FROM fee_catalog_items WHERE class_arm_id = $1) AS fees`,
    [armId],
  );
  const row = deps.rows[0];
  const blocking: string[] = [];
  if (Number(row?.enrolments ?? 0) > 0) blocking.push(`${row?.enrolments} enrolment(s)`);
  if (Number(row?.fees ?? 0) > 0) blocking.push(`${row?.fees} fee item(s)`);
  if (blocking.length > 0) {
    throw new TenantAccessError(
      'ARM_IN_USE',
      `Cannot delete this arm while it still has: ${blocking.join(', ')}. Deactivate it instead, or remove those first.`,
    );
  }
  try {
    const result = await client.query(`DELETE FROM class_arms WHERE id = $1`, [armId]);
    if ((result.rowCount ?? 0) === 0) {
      throw new TenantAccessError('ARM_NOT_FOUND', 'Not found');
    }
  } catch (err) {
    if (err instanceof TenantAccessError) throw err;
    const code = typeof err === 'object' && err && 'code' in err ? String(err.code) : '';
    if (code === '23503') {
      throw new TenantAccessError(
        'ARM_IN_USE',
        'Cannot delete this arm while other records still use it. Deactivate it instead.',
      );
    }
    throw err;
  }
}

/** Ensures enrolment arm (if any) belongs to the enrolment class group. */
export async function assertArmBelongsToClass(
  client: PoolClient,
  classGroupId: string,
  classArmId: string | null | undefined,
): Promise<void> {
  if (!classArmId) return;
  const result = await client.query(
    `SELECT id, status FROM class_arms WHERE id = $1 AND class_group_id = $2`,
    [classArmId, classGroupId],
  );
  if (!result.rows[0]) {
    throw new TenantAccessError('ARM_CLASS_MISMATCH', 'Arm does not belong to class group');
  }
  if (result.rows[0].status !== 'active') {
    throw new TenantAccessError('ARM_INACTIVE', 'Arm is inactive');
  }
}
