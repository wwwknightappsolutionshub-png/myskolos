import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';
import { upsertSourcedCalendarEvent } from './calendar.js';
import { createInAppNotification } from './messaging.js';
import { loadAnnouncementViewer } from './announcements.js';

async function isActiveFormTeacher(client: PoolClient, accountId: string): Promise<boolean> {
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

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^\d{2}:\d{2}$/;

function requireUuid(value: string, field: string): string {
  if (!UUID_RE.test(value)) throw new TenantAccessError('VALIDATION_ERROR', `${field} is invalid`);
  return value;
}

function isoDate(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

async function audit(
  client: PoolClient,
  accountId: string,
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

export async function hostelCaps(client: PoolClient, accountId: string) {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  const houseMaster = await accountHasRole(client, accountId, 'house_master');
  const healthOfficer = await accountHasRole(client, accountId, 'health_officer');
  const parent = await accountHasRole(client, accountId, 'parent');
  const student = await accountHasRole(client, accountId, 'student');
  const formTeacher = await isActiveFormTeacher(client, accountId);
  return {
    admin,
    houseMaster,
    healthOfficer,
    parent,
    student,
    formTeacher,
    canSetup: admin,
    canOps: admin || houseMaster,
    canRead: admin || houseMaster || healthOfficer || formTeacher || parent || student,
  };
}

function isFamilyOnly(caps: Awaited<ReturnType<typeof hostelCaps>>): boolean {
  return (caps.parent || caps.student) && !caps.admin && !caps.houseMaster && !caps.formTeacher;
}

async function requireHostelCap(
  client: PoolClient,
  accountId: string,
  key: 'canSetup' | 'canOps' | 'canRead',
) {
  const caps = await hostelCaps(client, accountId);
  if (!caps[key]) throw new TenantAccessError('HOSTEL_FORBIDDEN', 'Not allowed');
  return caps;
}

async function houseMasterHostelIds(client: PoolClient, accountId: string): Promise<string[]> {
  const rows = await client.query(`SELECT hostel_id FROM hostel_house_masters WHERE account_id = $1`, [
    accountId,
  ]);
  return rows.rows.map((r) => String(r.hostel_id));
}

async function formTeacherStudentIds(client: PoolClient, accountId: string): Promise<string[]> {
  const rows = await client.query(
    `SELECT DISTINCT e.student_id
     FROM form_teacher_assignments f
     JOIN staff_profiles s ON s.id = f.staff_profile_id
     JOIN student_enrolments e
       ON e.class_group_id = f.class_group_id AND e.status = 'enrolled'
     WHERE s.account_id = $1 AND f.status = 'active'`,
    [accountId],
  );
  return rows.rows.map((r) => String(r.student_id));
}

async function visibleStudentIds(client: PoolClient, accountId: string, caps: Awaited<ReturnType<typeof hostelCaps>>) {
  if (caps.admin) return null;
  if (caps.houseMaster) {
    const ids = await houseMasterHostelIds(client, accountId);
    if (!ids.length) return [];
    const rows = await client.query(
      `SELECT DISTINCT student_id FROM hostel_boarders WHERE hostel_id = ANY($1::uuid[])`,
      [ids],
    );
    return rows.rows.map((r) => String(r.student_id));
  }
  if (caps.formTeacher) return formTeacherStudentIds(client, accountId);
  const viewer = await loadAnnouncementViewer(client, accountId);
  const ids: string[] = [];
  if (viewer.studentId) ids.push(viewer.studentId);
  if (viewer.guardianId) {
    const kids = await client.query(
      `SELECT student_id FROM student_guardian_links WHERE guardian_id = $1`,
      [viewer.guardianId],
    );
    for (const r of kids.rows) ids.push(String(r.student_id));
  }
  return ids;
}

async function scopedHostelIds(
  client: PoolClient,
  accountId: string,
  caps: Awaited<ReturnType<typeof hostelCaps>>,
): Promise<string[] | null> {
  if (caps.admin) return null;
  if (caps.houseMaster) return houseMasterHostelIds(client, accountId);
  const studentIds = await visibleStudentIds(client, accountId, caps);
  if (!studentIds || studentIds.length === 0) return [];
  const rows = await client.query(
    `SELECT DISTINCT hostel_id FROM hostel_boarders WHERE student_id = ANY($1::uuid[])`,
    [studentIds],
  );
  return rows.rows.map((r) => String(r.hostel_id));
}

async function requireVisibleHostel(
  client: PoolClient,
  accountId: string,
  caps: Awaited<ReturnType<typeof hostelCaps>>,
  hostelId: string,
): Promise<void> {
  const ids = await scopedHostelIds(client, accountId, caps);
  if (ids && !ids.includes(hostelId)) throw new TenantAccessError('NOT_FOUND', 'Hostel not found');
}

function parseCustomFields(raw: unknown): Array<{ label: string; value: string }> {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((row) => row && typeof row === 'object')
    .map((row) => {
      const r = row as Record<string, unknown>;
      return { label: String(r.label ?? '').trim().slice(0, 80), value: String(r.value ?? '').trim().slice(0, 500) };
    })
    .filter((r) => r.label);
}

function mapHostel(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    name: String(r.name),
    genderFor: String(r.gender_for) as 'boys' | 'girls',
    amountKobo: Number(r.amount_kobo ?? 0),
    houseMasterNames: r.house_master_names == null ? '' : String(r.house_master_names),
    roomCount: Number(r.room_count ?? 0),
    boarderCount: Number(r.boarder_count ?? 0),
    customFields: parseCustomFields(r.custom_fields),
  };
}

const HOSTEL_LIST_SQL = `SELECT h.*,
       (SELECT string_agg(a.display_name, ', ' ORDER BY a.display_name)
          FROM hostel_house_masters m JOIN school_accounts a ON a.id = m.account_id
         WHERE m.hostel_id = h.id) AS house_master_names,
       (SELECT count(*)::int FROM hostel_rooms r WHERE r.hostel_id = h.id) AS room_count,
       (SELECT count(*)::int FROM hostel_boarders b WHERE b.hostel_id = h.id) AS boarder_count
     FROM hostels h`;

export async function hostelContext(client: PoolClient, accountId: string) {
  const caps = await requireHostelCap(client, accountId, 'canRead');
  const years = await client.query(
    `SELECT id, name FROM academic_years ORDER BY starts_on DESC`,
  );
  const terms = await client.query(
    `SELECT id, academic_year_id, name, starts_on, ends_on FROM academic_terms ORDER BY starts_on DESC`,
  );
  return {
    caps,
    years: years.rows.map((y) => ({ id: String(y.id), name: String(y.name) })),
    terms: terms.rows.map((t) => ({
      id: String(t.id),
      academicYearId: String(t.academic_year_id),
      name: String(t.name),
      startsOn: isoDate(t.starts_on),
      endsOn: isoDate(t.ends_on),
    })),
  };
}

export async function listHostels(client: PoolClient, accountId: string) {
  const caps = await requireHostelCap(client, accountId, 'canRead');
  let sql = `${HOSTEL_LIST_SQL}`;
  const params: unknown[] = [];
  if (caps.houseMaster && !caps.admin) {
    params.push(accountId);
    sql += ` JOIN hostel_house_masters hm ON hm.hostel_id = h.id AND hm.account_id = $1`;
  } else if (!caps.admin && (caps.formTeacher || caps.parent || caps.student)) {
    const studentIds = await visibleStudentIds(client, accountId, caps);
    if (!studentIds || studentIds.length === 0) return [];
    params.push(studentIds);
    sql += ` WHERE EXISTS (
      SELECT 1 FROM hostel_boarders b WHERE b.hostel_id = h.id AND b.student_id = ANY($1::uuid[])
    )`;
  }
  sql += ` ORDER BY h.name`;
  const rows = await client.query(sql, params);
  return rows.rows.map((r) => mapHostel(r as Record<string, unknown>));
}

export async function getHostel(client: PoolClient, accountId: string, hostelId: string) {
  const caps = await requireHostelCap(client, accountId, 'canRead');
  requireUuid(hostelId, 'hostelId');
  await requireVisibleHostel(client, accountId, caps, hostelId);
  const row = await client.query(`${HOSTEL_LIST_SQL} WHERE h.id = $1`, [hostelId]);
  if (!row.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Hostel not found');
  const rooms = await client.query(
    `SELECT r.id, r.name, r.beds,
            (SELECT count(*)::int FROM hostel_boarders b
              WHERE b.room_id = r.id
                AND b.academic_term_id = COALESCE(
                  (SELECT t.id FROM academic_terms t
                    WHERE CURRENT_DATE BETWEEN t.starts_on AND t.ends_on
                    ORDER BY t.starts_on DESC LIMIT 1),
                  '00000000-0000-4000-8000-000000000000'::uuid)) AS occupied
       FROM hostel_rooms r
      WHERE r.hostel_id = $1
      ORDER BY r.name`,
    [hostelId],
  );
  const masters = await client.query(
    `SELECT m.id, m.account_id, a.display_name, a.email_normalized, a.phone_e164, a.status
     FROM hostel_house_masters m
     JOIN school_accounts a ON a.id = m.account_id
     WHERE m.hostel_id = $1
     ORDER BY a.display_name`,
    [hostelId],
  );
  return {
    ...mapHostel(row.rows[0] as Record<string, unknown>),
    rooms: rooms.rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      beds: Number(r.beds),
      occupied: Number(r.occupied ?? 0),
      free: Math.max(0, Number(r.beds) - Number(r.occupied ?? 0)),
    })),
    houseMasters:
      isFamilyOnly(caps)
        ? []
        : masters.rows.map((r) => ({
            id: String(r.id),
            accountId: String(r.account_id),
            name: String(r.display_name),
            contact: r.phone_e164 == null ? String(r.email_normalized ?? '') : String(r.phone_e164),
            status: String(r.status),
          })),
  };
}

export async function listHostelOccupancy(
  client: PoolClient,
  accountId: string,
  academicTermId: string,
) {
  const caps = await requireHostelCap(client, accountId, 'canRead');
  requireUuid(academicTermId, 'academicTermId');
  const term = await client.query(`SELECT id FROM academic_terms WHERE id = $1`, [academicTermId]);
  if (!term.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Term not found');
  const params: unknown[] = [academicTermId];
  let hostelFilter = '';
  if (caps.houseMaster && !caps.admin) {
    params.push(accountId);
    hostelFilter = ` AND EXISTS (
      SELECT 1 FROM hostel_house_masters hm
       WHERE hm.hostel_id = h.id AND hm.account_id = $${params.length})`;
  } else if (!caps.admin && (caps.formTeacher || caps.parent || caps.student)) {
    const studentIds = await visibleStudentIds(client, accountId, caps);
    if (!studentIds || studentIds.length === 0) return [];
    params.push(studentIds);
    hostelFilter = ` AND EXISTS (
      SELECT 1 FROM hostel_boarders b2
       WHERE b2.hostel_id = h.id AND b2.academic_term_id = $1 AND b2.student_id = ANY($${params.length}::uuid[]))`;
  }
  const rows = await client.query(
    `SELECT h.id AS hostel_id, h.name AS hostel_name, h.gender_for,
            r.id AS room_id, r.name AS room_name, r.beds,
            (SELECT count(*)::int FROM hostel_boarders b
              WHERE b.room_id = r.id AND b.academic_term_id = $1) AS occupied
       FROM hostels h
       JOIN hostel_rooms r ON r.hostel_id = h.id
      WHERE true ${hostelFilter}
      ORDER BY h.name, r.name`,
    params,
  );
  return rows.rows.map((r) => ({
    hostelId: String(r.hostel_id),
    hostelName: String(r.hostel_name),
    genderFor: String(r.gender_for),
    roomId: String(r.room_id),
    roomName: String(r.room_name),
    beds: Number(r.beds),
    occupied: Number(r.occupied ?? 0),
    free: Math.max(0, Number(r.beds) - Number(r.occupied ?? 0)),
  }));
}

export async function createHostel(
  client: PoolClient,
  accountId: string,
  input: { name: string; genderFor: 'boys' | 'girls' },
) {
  await requireHostelCap(client, accountId, 'canSetup');
  const name = input.name.trim();
  if (!name) throw new TenantAccessError('VALIDATION_ERROR', 'Hostel name is required');
  if (input.genderFor !== 'boys' && input.genderFor !== 'girls') {
    throw new TenantAccessError('VALIDATION_ERROR', 'For must be Boys or Girls');
  }
  const id = newId();
  try {
    await client.query(
      `INSERT INTO hostels (id, name, gender_for, created_by) VALUES ($1,$2,$3,$4)`,
      [id, name.slice(0, 160), input.genderFor, accountId],
    );
  } catch (err) {
    if ((err as { code?: string }).code === '23505') {
      throw new TenantAccessError('HOSTEL_NAME_TAKEN', 'A hostel with that name already exists');
    }
    throw err;
  }
  await audit(client, accountId, 'hostel.create', 'hostel', id, name);
  return getHostel(client, accountId, id);
}

export async function patchHostel(
  client: PoolClient,
  accountId: string,
  hostelId: string,
  input: {
    name?: string | undefined;
    genderFor?: 'boys' | 'girls' | undefined;
    amountKobo?: number | undefined;
    customFields?: Array<{ label: string; value: string }> | undefined;
  },
) {
  await requireHostelCap(client, accountId, 'canSetup');
  requireUuid(hostelId, 'hostelId');
  const existing = await client.query(`SELECT * FROM hostels WHERE id = $1`, [hostelId]);
  if (!existing.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Hostel not found');
  const cur = existing.rows[0] as Record<string, unknown>;
  const name = (input.name ?? String(cur.name)).trim();
  const genderFor = input.genderFor ?? String(cur.gender_for);
  if (genderFor !== 'boys' && genderFor !== 'girls') {
    throw new TenantAccessError('VALIDATION_ERROR', 'For must be Boys or Girls');
  }
  const amount =
    input.amountKobo === undefined ? Number(cur.amount_kobo ?? 0) : Math.floor(Number(input.amountKobo));
  if (!Number.isFinite(amount) || amount < 0) {
    throw new TenantAccessError('VALIDATION_ERROR', 'amountKobo is invalid');
  }
  const custom =
    input.customFields === undefined ? parseCustomFields(cur.custom_fields) : parseCustomFields(input.customFields);
  let feeCategoryId = cur.fee_category_id == null ? null : String(cur.fee_category_id);
  let feeItemId = cur.fee_catalog_item_id == null ? null : String(cur.fee_catalog_item_id);
  if (input.amountKobo !== undefined) {
    const synced = await upsertHostelFeeCatalog(client, accountId, {
      hostelName: name,
      amountKobo: amount,
      feeCategoryId,
      feeItemId,
    });
    feeCategoryId = synced.feeCategoryId;
    feeItemId = synced.feeItemId;
  }
  await client.query(
    `UPDATE hostels
     SET name = $2, gender_for = $3, amount_kobo = $4, custom_fields = $5::jsonb,
         fee_category_id = $6, fee_catalog_item_id = $7, updated_at = now()
     WHERE id = $1`,
    [hostelId, name.slice(0, 160), genderFor, amount, JSON.stringify(custom), feeCategoryId, feeItemId],
  );
  await audit(client, accountId, 'hostel.patch', 'hostel', hostelId, name);
  return getHostel(client, accountId, hostelId);
}

async function upsertHostelFeeCatalog(
  client: PoolClient,
  accountId: string,
  input: {
    hostelName: string;
    amountKobo: number;
    feeCategoryId: string | null;
    feeItemId: string | null;
  },
) {
  let categoryId = input.feeCategoryId;
  if (!categoryId) {
    const cat = await client.query(`SELECT id FROM fee_categories WHERE lower(name) = 'hostel' LIMIT 1`);
    if (cat.rows[0]) categoryId = String(cat.rows[0].id);
    else {
      categoryId = newId();
      await client.query(
        `INSERT INTO fee_categories (id, name, description, created_by)
         VALUES ($1,'Hostel','Boarding / hostel termly fee',$2)`,
        [categoryId, accountId],
      );
    }
  }
  let itemId = input.feeItemId;
  const itemName = `Hostel — ${input.hostelName}`.slice(0, 160);
  if (itemId) {
    await client.query(
      `UPDATE fee_catalog_items SET name = $2, amount_kobo = $3, updated_at = now(), active = true WHERE id = $1`,
      [itemId, itemName, input.amountKobo],
    );
  } else {
    itemId = newId();
    await client.query(
      `INSERT INTO fee_catalog_items (id, category_id, name, amount_kobo, currency, created_by)
       VALUES ($1,$2,$3,$4,'NGN',$5)`,
      [itemId, categoryId, itemName, input.amountKobo, accountId],
    );
  }
  return { feeCategoryId: categoryId, feeItemId: itemId };
}

export async function deleteHostel(client: PoolClient, accountId: string, hostelId: string) {
  await requireHostelCap(client, accountId, 'canSetup');
  requireUuid(hostelId, 'hostelId');
  const assigned = await client.query(
    `SELECT count(*)::int AS c FROM hostel_boarders WHERE hostel_id = $1`,
    [hostelId],
  );
  if (Number(assigned.rows[0]?.c ?? 0) > 0) {
    throw new TenantAccessError('HOSTEL_HAS_BOARDERS', 'Delete is blocked while boarders are assigned');
  }
  await client.query(`DELETE FROM hostels WHERE id = $1`, [hostelId]);
  await audit(client, accountId, 'hostel.delete', 'hostel', hostelId, 'deleted');
  return { deleted: true };
}

export async function addHostelRoom(
  client: PoolClient,
  accountId: string,
  hostelId: string,
  input: { name: string; beds: number },
) {
  await requireHostelCap(client, accountId, 'canSetup');
  requireUuid(hostelId, 'hostelId');
  const name = input.name.trim();
  const beds = Math.floor(Number(input.beds));
  if (!name) throw new TenantAccessError('VALIDATION_ERROR', 'Room name is required');
  if (!Number.isFinite(beds) || beds < 1 || beds > 40) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Beds must be between 1 and 40');
  }
  const hostel = await client.query(`SELECT id FROM hostels WHERE id = $1`, [hostelId]);
  if (!hostel.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Hostel not found');
  const id = newId();
  try {
    await client.query(
      `INSERT INTO hostel_rooms (id, hostel_id, name, beds) VALUES ($1,$2,$3,$4)`,
      [id, hostelId, name.slice(0, 80), beds],
    );
  } catch (err) {
    if ((err as { code?: string }).code === '23505') {
      throw new TenantAccessError('ROOM_NAME_TAKEN', 'That room name is already used in this hostel');
    }
    throw err;
  }
  await audit(client, accountId, 'hostel.room.create', 'hostel_room', id, name);
  return getHostel(client, accountId, hostelId);
}

export async function searchHostelStaff(client: PoolClient, accountId: string, q: string) {
  await requireHostelCap(client, accountId, 'canSetup');
  const query = q.trim().slice(0, 80);
  if (query.length < 1) return [];
  const like = `%${query.replace(/[%_]/g, '')}%`;
  const rows = await client.query(
    `SELECT a.id, a.display_name, a.email_normalized, a.status, s.id AS staff_profile_id
     FROM school_accounts a
     JOIN staff_profiles s ON s.account_id = a.id
     JOIN account_roles r ON r.account_id = a.id
     WHERE a.status IN ('active', 'invited')
       AND r.role_id = ANY($2::text[])
       AND (
         a.display_name ILIKE $1 OR a.email_normalized ILIKE $1
         OR s.given_name ILIKE $1 OR s.family_name ILIKE $1 OR s.staff_number ILIKE $1
       )
     GROUP BY a.id, s.id
     ORDER BY a.display_name
     LIMIT 20`,
    [like, ['teacher', 'house_master', 'school_admin', 'health_officer', 'librarian']],
  );
  return rows.rows.map((r) => ({
    accountId: String(r.id),
    name: String(r.display_name),
    email: r.email_normalized == null ? null : String(r.email_normalized),
    status: String(r.status),
  }));
}

export async function assignHouseMaster(
  client: PoolClient,
  accountId: string,
  input: { staffAccountId: string; hostelId: string },
) {
  await requireHostelCap(client, accountId, 'canSetup');
  const staffAccountId = requireUuid(input.staffAccountId, 'staffAccountId');
  const hostelId = requireUuid(input.hostelId, 'hostelId');
  const hostel = await client.query(`SELECT id FROM hostels WHERE id = $1`, [hostelId]);
  if (!hostel.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Hostel not found');
  const staff = await client.query(
    `SELECT a.id FROM school_accounts a
     JOIN staff_profiles s ON s.account_id = a.id
     WHERE a.id = $1 AND a.status IN ('active', 'invited')`,
    [staffAccountId],
  );
  if (!staff.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Staff member not found');
  const taken = await client.query(
    `SELECT hostel_id FROM hostel_house_masters WHERE account_id = $1`,
    [staffAccountId],
  );
  if (taken.rows[0]) {
    throw new TenantAccessError('HOUSE_MASTER_ASSIGNED', 'That house master is already assigned to a hostel');
  }
  await client.query(
    `INSERT INTO account_roles (account_id, role_id) VALUES ($1,'house_master')
     ON CONFLICT DO NOTHING`,
    [staffAccountId],
  );
  const id = newId();
  await client.query(
    `INSERT INTO hostel_house_masters (id, hostel_id, account_id, assigned_by) VALUES ($1,$2,$3,$4)`,
    [id, hostelId, staffAccountId, accountId],
  );
  await audit(client, accountId, 'hostel.house_master.assign', 'hostel', hostelId, staffAccountId);
  return getHostel(client, accountId, hostelId);
}

export async function listHouseMasters(client: PoolClient, accountId: string) {
  const caps = await requireHostelCap(client, accountId, 'canRead');
  if (isFamilyOnly(caps)) return [];
  let sql = `SELECT m.id, m.account_id, m.hostel_id, h.name AS hostel_name, a.display_name, a.email_normalized, a.phone_e164, a.status
     FROM hostel_house_masters m
     JOIN hostels h ON h.id = m.hostel_id
     JOIN school_accounts a ON a.id = m.account_id`;
  const params: unknown[] = [];
  if (caps.houseMaster && !caps.admin) {
    params.push(accountId);
    sql += ` WHERE m.account_id = $1`;
  } else if (caps.formTeacher && !caps.admin) {
    const ids = await scopedHostelIds(client, accountId, caps);
    if (!ids || ids.length === 0) return [];
    params.push(ids);
    sql += ` WHERE m.hostel_id = ANY($1::uuid[])`;
  }
  sql += ` ORDER BY a.display_name`;
  const rows = await client.query(sql, params);
  return rows.rows.map((r) => ({
    id: String(r.id),
    accountId: String(r.account_id ?? ''),
    name: String(r.display_name),
    hostelId: String(r.hostel_id),
    hostelName: String(r.hostel_name),
    contact: r.phone_e164 == null ? String(r.email_normalized ?? '') : String(r.phone_e164),
    status: String(r.status),
  }));
}

export async function listHostelPupils(client: PoolClient, accountId: string, academicYearId: string) {
  await requireHostelCap(client, accountId, 'canSetup');
  requireUuid(academicYearId, 'academicYearId');
  const rows = await client.query(
    `SELECT sp.id, sp.given_name, sp.family_name, sp.admission_number, sp.gender
     FROM student_enrolments e
     JOIN student_profiles sp ON sp.id = e.student_id
     WHERE e.academic_year_id = $1 AND e.status = 'enrolled' AND sp.status = 'active'
     ORDER BY sp.family_name, sp.given_name`,
    [academicYearId],
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    name: `${r.given_name} ${r.family_name}`.trim(),
    admissionNumber: r.admission_number == null ? null : String(r.admission_number),
    gender: r.gender == null ? null : String(r.gender),
  }));
}

async function createTermlyHostelCharge(
  client: PoolClient,
  accountId: string,
  input: {
    studentId: string;
    academicYearId: string;
    academicTermId: string;
    hostelName: string;
    amountKobo: number;
  },
): Promise<string | null> {
  const amount = Math.floor(Number(input.amountKobo));
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new TenantAccessError(
      'HOSTEL_FEE_NOT_SET',
      'Set the termly hostel fee before assigning boarders',
    );
  }
  const enrolled = await client.query(
    `SELECT e.class_group_id
     FROM student_enrolments e
     JOIN student_profiles sp ON sp.id = e.student_id
     WHERE e.student_id = $1 AND e.academic_year_id = $2 AND e.status = 'enrolled' AND sp.status = 'active'`,
    [input.studentId, input.academicYearId],
  );
  if (!enrolled.rows[0]) {
    throw new TenantAccessError('CHARGE_INELIGIBLE', 'Student is not enrolled in that year');
  }
  const chargeId = newId();
  await client.query(
    `INSERT INTO student_charges (
       id, student_id, academic_year_id, academic_term_id, class_group_id,
       name, amount_kobo, created_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      chargeId,
      input.studentId,
      input.academicYearId,
      input.academicTermId,
      enrolled.rows[0].class_group_id,
      `Hostel — ${input.hostelName}`.slice(0, 160),
      amount,
      accountId,
    ],
  );
  await audit(client, accountId, 'ledger.charge.create', 'student_charge', chargeId, 'hostel termly');
  return chargeId;
}

export async function assignBoarder(
  client: PoolClient,
  accountId: string,
  hostelId: string,
  input: { studentId: string; roomId: string; academicYearId: string; academicTermId: string },
) {
  await requireHostelCap(client, accountId, 'canSetup');
  requireUuid(hostelId, 'hostelId');
  const studentId = requireUuid(input.studentId, 'studentId');
  const roomId = requireUuid(input.roomId, 'roomId');
  const academicYearId = requireUuid(input.academicYearId, 'academicYearId');
  const academicTermId = requireUuid(input.academicTermId, 'academicTermId');
  const hostel = await client.query(`SELECT name, gender_for, amount_kobo FROM hostels WHERE id = $1`, [
    hostelId,
  ]);
  if (!hostel.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Hostel not found');
  const room = await client.query(`SELECT id, beds, hostel_id FROM hostel_rooms WHERE id = $1 FOR UPDATE`, [
    roomId,
  ]);
  if (!room.rows[0] || String(room.rows[0].hostel_id) !== hostelId) {
    throw new TenantAccessError('NOT_FOUND', 'Room not found');
  }
  const term = await client.query(`SELECT academic_year_id FROM academic_terms WHERE id = $1`, [
    academicTermId,
  ]);
  if (!term.rows[0] || String(term.rows[0].academic_year_id) !== academicYearId) {
    throw new TenantAccessError('FEE_SCOPE_INVALID', 'Term is not in that academic year');
  }
  const dup = await client.query(
    `SELECT id FROM hostel_boarders WHERE student_id = $1 AND academic_term_id = $2`,
    [studentId, academicTermId],
  );
  if (dup.rows[0]) {
    throw new TenantAccessError('STUDENT_IN_HOSTEL', 'Student is already in a hostel this term');
  }
  const student = await client.query(
    `SELECT gender, given_name, family_name FROM student_profiles WHERE id = $1 AND status = 'active'`,
    [studentId],
  );
  if (!student.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Student not found');
  const gender = student.rows[0].gender == null ? '' : String(student.rows[0].gender);
  const want = String(hostel.rows[0].gender_for);
  if (want === 'boys' && gender !== 'male') {
    throw new TenantAccessError('HOSTEL_GENDER', 'Only male students can be assigned to a boys hostel');
  }
  if (want === 'girls' && gender !== 'female') {
    throw new TenantAccessError('HOSTEL_GENDER', 'Only female students can be assigned to a girls hostel');
  }
  const occ = await client.query(
    `SELECT count(*)::int AS c FROM hostel_boarders WHERE room_id = $1 AND academic_term_id = $2`,
    [roomId, academicTermId],
  );
  if (Number(occ.rows[0]?.c ?? 0) >= Number(room.rows[0].beds)) {
    throw new TenantAccessError('ROOM_FULL', 'That room has no free beds');
  }
  const chargeId = await createTermlyHostelCharge(client, accountId, {
    studentId,
    academicYearId,
    academicTermId,
    hostelName: String(hostel.rows[0].name),
    amountKobo: Number(hostel.rows[0].amount_kobo ?? 0),
  });
  const id = newId();
  await client.query(
    `INSERT INTO hostel_boarders (
       id, hostel_id, room_id, student_id, academic_year_id, academic_term_id, assigned_by, ledger_charge_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [id, hostelId, roomId, studentId, academicYearId, academicTermId, accountId, chargeId],
  );
  const hostelLabel = String(hostel.rows[0].name).slice(0, 240);
  await client.query(`UPDATE student_profiles SET hostel_this_term = $2 WHERE id = $1`, [
    studentId,
    hostelLabel,
  ]);
  await audit(client, accountId, 'hostel.boarder.assign', 'student_profile', studentId, hostelLabel);
  return { id, ledgerChargeId: chargeId };
}

const BOARDER_SQL = `SELECT b.id, b.student_id, b.hostel_id, b.room_id, b.academic_term_id,
       sp.given_name, sp.family_name, sp.admission_number,
       h.name AS hostel_name, h.gender_for,
       rm.name AS room_name, rm.beds,
       cg.name AS class_name,
       NULLIF(trim(both from concat_ws(' ', ft.given_name, ft.family_name)), '') AS class_teacher,
       (SELECT count(*)::int FROM hostel_boarders x
         WHERE x.room_id = rm.id AND x.academic_term_id = b.academic_term_id) AS occupants
     FROM hostel_boarders b
     JOIN hostels h ON h.id = b.hostel_id
     JOIN hostel_rooms rm ON rm.id = b.room_id
     JOIN student_profiles sp ON sp.id = b.student_id
     LEFT JOIN student_enrolments e
       ON e.student_id = sp.id AND e.academic_year_id = b.academic_year_id AND e.status = 'enrolled'
     LEFT JOIN class_groups cg ON cg.id = e.class_group_id
     LEFT JOIN LATERAL (
       SELECT s.given_name, s.family_name
       FROM form_teacher_assignments f
       JOIN staff_profiles s ON s.id = f.staff_profile_id
       WHERE f.class_group_id = e.class_group_id AND f.status = 'active'
       LIMIT 1
     ) ft ON true`;

function mapBoarder(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    studentId: String(r.student_id),
    name: `${r.given_name} ${r.family_name}`.trim(),
    studentNumber: r.admission_number == null ? '—' : String(r.admission_number),
    className: r.class_name == null ? '—' : String(r.class_name),
    classTeacher: r.class_teacher == null ? '—' : String(r.class_teacher),
    roomName: String(r.room_name),
    occupants: Number(r.occupants ?? 0),
    beds: Number(r.beds ?? 0),
    hostelId: String(r.hostel_id),
    hostelName: String(r.hostel_name),
    genderFor: String(r.gender_for),
  };
}

export async function listBoarders(
  client: PoolClient,
  accountId: string,
  input: { genderFor?: 'boys' | 'girls' | undefined; hostelId?: string | undefined; academicTermId?: string | undefined },
) {
  const caps = await requireHostelCap(client, accountId, 'canRead');
  const clauses: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, value: unknown) => {
    params.push(value);
    clauses.push(sql.replace('?', `$${params.length}`));
  };
  if (input.genderFor) add(`h.gender_for = ?`, input.genderFor);
  if (input.hostelId) add(`b.hostel_id = ?`, requireUuid(input.hostelId, 'hostelId'));
  if (input.academicTermId) add(`b.academic_term_id = ?`, requireUuid(input.academicTermId, 'academicTermId'));
  if (caps.houseMaster && !caps.admin) {
    const ids = await houseMasterHostelIds(client, accountId);
    add(`b.hostel_id = ANY(?::uuid[])`, ids);
  } else if (!caps.admin && (caps.formTeacher || caps.parent || caps.student)) {
    const studentIds = await visibleStudentIds(client, accountId, caps);
    if (!studentIds || studentIds.length === 0) return [];
    add(`b.student_id = ANY(?::uuid[])`, studentIds);
  }
  const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '';
  const rows = await client.query(`${BOARDER_SQL}${where} ORDER BY sp.family_name, sp.given_name`, params);
  return rows.rows.map((r) => mapBoarder(r as Record<string, unknown>));
}

export async function createHostelIncident(
  client: PoolClient,
  accountId: string,
  input: {
    hostelId?: string | null | undefined;
    title: string;
    location: string;
    incidentDate: string;
    incidentTime: string;
    fatalityCode: 'none' | 'injury' | 'fatality';
    supportNeeds?: string | undefined;
    otherComments?: string | undefined;
  },
) {
  const caps = await requireHostelCap(client, accountId, 'canOps');
  if (!ISO_DATE.test(input.incidentDate) || !HHMM.test(input.incidentTime)) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Incident date or time is invalid');
  }
  let hostelId = input.hostelId ? requireUuid(input.hostelId, 'hostelId') : null;
  if (caps.houseMaster && !caps.admin) {
    const ids = await houseMasterHostelIds(client, accountId);
    if (hostelId && !ids.includes(hostelId)) throw new TenantAccessError('HOSTEL_FORBIDDEN', 'Not allowed');
    if (!hostelId) hostelId = ids[0] ?? null;
  }
  const id = newId();
  await client.query(
    `INSERT INTO hostel_incidents (
       id, hostel_id, title, location, incident_date, incident_time, fatality_code, support_needs, other_comments, created_by
     ) VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10)`,
    [
      id,
      hostelId,
      input.title.trim().slice(0, 200),
      input.location.trim().slice(0, 200),
      input.incidentDate,
      input.incidentTime,
      input.fatalityCode,
      (input.supportNeeds ?? '').trim().slice(0, 1000),
      (input.otherComments ?? '').trim().slice(0, 2000),
      accountId,
    ],
  );
  const admins = await client.query(
    `SELECT a.id FROM school_accounts a
     JOIN account_roles r ON r.account_id = a.id
     WHERE r.role_id = 'school_admin' AND a.status = 'active'`,
  );
  for (const admin of admins.rows) {
    await createInAppNotification(client, {
      accountId: String(admin.id),
      kind: 'hostel',
      title: 'Hostel incident reported',
      body: `${input.title.trim()} at ${input.location.trim()}`,
      href: '/app/facilities/hostels',
      sourceType: 'hostel_incident',
      sourceId: id,
    });
  }
  await audit(client, accountId, 'hostel.incident.create', 'hostel_incident', id, input.title.trim());
  return { id };
}

export async function listHostelIncidents(client: PoolClient, accountId: string) {
  const caps = await requireHostelCap(client, accountId, 'canRead');
  if (isFamilyOnly(caps)) return [];
  let sql = `SELECT i.*, a.display_name AS reporter, h.name AS hostel_name
     FROM hostel_incidents i
     JOIN school_accounts a ON a.id = i.created_by
     LEFT JOIN hostels h ON h.id = i.hostel_id`;
  const params: unknown[] = [];
  if (caps.houseMaster && !caps.admin) {
    params.push(accountId);
    sql += ` WHERE i.hostel_id IN (SELECT hostel_id FROM hostel_house_masters WHERE account_id = $1)`;
  } else if (caps.formTeacher && !caps.admin) {
    const ids = await scopedHostelIds(client, accountId, caps);
    if (!ids || ids.length === 0) return [];
    params.push(ids);
    sql += ` WHERE i.hostel_id = ANY($1::uuid[])`;
  }
  sql += ` ORDER BY i.incident_date DESC, i.created_at DESC LIMIT 200`;
  const rows = await client.query(sql, params);
  return rows.rows.map((r) => ({
    id: String(r.id),
    hostelId: r.hostel_id == null ? null : String(r.hostel_id),
    hostelName: r.hostel_name == null ? null : String(r.hostel_name),
    title: String(r.title),
    location: String(r.location),
    incidentDate: isoDate(r.incident_date),
    incidentTime: String(r.incident_time),
    fatalityCode: String(r.fatality_code),
    supportNeeds: String(r.support_needs ?? ''),
    otherComments: String(r.other_comments ?? ''),
    reporter: String(r.reporter),
  }));
}

export async function createHostelVisitor(
  client: PoolClient,
  accountId: string,
  input: { hostelId: string; studentId?: string | null | undefined; visitorName: string; purpose?: string | undefined },
) {
  const caps = await requireHostelCap(client, accountId, 'canOps');
  const hostelId = requireUuid(input.hostelId, 'hostelId');
  if (caps.houseMaster && !caps.admin) {
    const ids = await houseMasterHostelIds(client, accountId);
    if (!ids.includes(hostelId)) throw new TenantAccessError('HOSTEL_FORBIDDEN', 'Not allowed');
  }
  const id = newId();
  await client.query(
    `INSERT INTO hostel_visitors (id, hostel_id, student_id, visitor_name, purpose, created_by)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [
      id,
      hostelId,
      input.studentId ? requireUuid(input.studentId, 'studentId') : null,
      input.visitorName.trim().slice(0, 160),
      (input.purpose ?? '').trim().slice(0, 500),
      accountId,
    ],
  );
  await audit(client, accountId, 'hostel.visitor.create', 'hostel_visitor', id, input.visitorName.trim());
  return { id };
}

export async function checkoutHostelVisitor(client: PoolClient, accountId: string, visitorId: string) {
  const caps = await requireHostelCap(client, accountId, 'canOps');
  requireUuid(visitorId, 'visitorId');
  const row = await client.query(`SELECT hostel_id FROM hostel_visitors WHERE id = $1 AND left_at IS NULL`, [
    visitorId,
  ]);
  if (!row.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Open visitor record not found');
  await requireVisibleHostel(client, accountId, caps, String(row.rows[0].hostel_id));
  const res = await client.query(
    `UPDATE hostel_visitors SET left_at = now() WHERE id = $1 AND left_at IS NULL RETURNING id`,
    [visitorId],
  );
  if (!res.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Open visitor record not found');
  return { id: visitorId, left: true };
}

export async function listHostelVisitors(client: PoolClient, accountId: string) {
  const caps = await requireHostelCap(client, accountId, 'canRead');
  let sql = `SELECT v.*, h.name AS hostel_name,
            NULLIF(trim(both from concat_ws(' ', sp.given_name, sp.family_name)), '') AS student_name
     FROM hostel_visitors v
     JOIN hostels h ON h.id = v.hostel_id
     LEFT JOIN student_profiles sp ON sp.id = v.student_id`;
  const params: unknown[] = [];
  if (isFamilyOnly(caps)) {
    return [];
  }
  if (caps.houseMaster && !caps.admin) {
    params.push(accountId);
    sql += ` WHERE v.hostel_id IN (SELECT hostel_id FROM hostel_house_masters WHERE account_id = $1)`;
  } else if (caps.formTeacher && !caps.admin) {
    const studentIds = await formTeacherStudentIds(client, accountId);
    if (studentIds.length === 0) return [];
    params.push(studentIds);
    sql += ` WHERE v.student_id = ANY($1::uuid[])`;
  }
  sql += ` ORDER BY v.arrived_at DESC LIMIT 200`;
  const rows = await client.query(sql, params);
  return rows.rows.map((r) => ({
    id: String(r.id),
    hostelId: String(r.hostel_id),
    hostelName: String(r.hostel_name),
    visitorName: String(r.visitor_name),
    studentId: r.student_id == null ? null : String(r.student_id),
    studentName: r.student_name == null ? null : String(r.student_name),
    purpose: String(r.purpose ?? ''),
    arrivedAt: new Date(String(r.arrived_at)).toISOString(),
    leftAt: r.left_at == null ? null : new Date(String(r.left_at)).toISOString(),
  }));
}

export async function createHostelLeaveOut(
  client: PoolClient,
  accountId: string,
  input: { hostelId: string; studentId: string; startsOn: string; endsOn: string; reason: string },
) {
  const caps = await requireHostelCap(client, accountId, 'canRead');
  const hostelId = requireUuid(input.hostelId, 'hostelId');
  const studentId = requireUuid(input.studentId, 'studentId');
  if (!ISO_DATE.test(input.startsOn) || !ISO_DATE.test(input.endsOn) || input.endsOn < input.startsOn) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Leave-out dates are invalid');
  }
  if (caps.canOps) {
    if (caps.houseMaster && !caps.admin) {
      const ids = await houseMasterHostelIds(client, accountId);
      if (!ids.includes(hostelId)) throw new TenantAccessError('HOSTEL_FORBIDDEN', 'Not allowed');
    }
  } else if (caps.parent || caps.student) {
    const allowed = await visibleStudentIds(client, accountId, caps);
    if (!allowed || !allowed.includes(studentId)) {
      throw new TenantAccessError('HOSTEL_FORBIDDEN', 'Not allowed');
    }
  } else {
    throw new TenantAccessError('HOSTEL_FORBIDDEN', 'Not allowed');
  }
  const boarder = await client.query(
    `SELECT id FROM hostel_boarders WHERE hostel_id = $1 AND student_id = $2`,
    [hostelId, studentId],
  );
  if (!boarder.rows[0]) throw new TenantAccessError('NOT_A_BOARDER', 'Student is not a boarder in that hostel');
  const openLeave = await client.query(
    `SELECT id FROM hostel_leave_outs
     WHERE student_id = $1 AND status IN ('pending', 'approved', 'out', 'late')
     LIMIT 1`,
    [studentId],
  );
  if (openLeave.rows[0]) {
    throw new TenantAccessError('LEAVE_ALREADY_OPEN', 'This student already has an open leave-out');
  }
  const id = newId();
  await client.query(
    `INSERT INTO hostel_leave_outs (id, hostel_id, student_id, starts_on, ends_on, reason, created_by)
     VALUES ($1,$2,$3,$4::date,$5::date,$6,$7)`,
    [id, hostelId, studentId, input.startsOn, input.endsOn, input.reason.trim().slice(0, 500), accountId],
  );
  const student = await client.query(
    `SELECT given_name, family_name FROM student_profiles WHERE id = $1`,
    [studentId],
  );
  const name = student.rows[0]
    ? `${student.rows[0].given_name} ${student.rows[0].family_name}`.trim()
    : 'Boarder';
  await upsertSourcedCalendarEvent(client, accountId, {
    title: `Hostel leave-out · ${name}`,
    body: input.reason.trim().slice(0, 2000),
    eventDate: input.startsOn,
    sourceType: 'hostel_leave_out',
    sourceId: id,
  });
  await audit(client, accountId, 'hostel.leave_out.create', 'hostel_leave_out', id, name);
  return { id };
}

type LeaveOutStatus = 'pending' | 'approved' | 'denied' | 'out' | 'returned' | 'late';

const LEAVE_NEXT: Record<string, LeaveOutStatus[]> = {
  pending: ['approved', 'denied'],
  approved: ['out', 'denied'],
  out: ['returned', 'late'],
  late: ['returned'],
};

export async function patchHostelLeaveOut(
  client: PoolClient,
  accountId: string,
  leaveId: string,
  status: LeaveOutStatus,
) {
  const caps = await requireHostelCap(client, accountId, 'canOps');
  requireUuid(leaveId, 'leaveId');
  const cur = await client.query(`SELECT status, hostel_id FROM hostel_leave_outs WHERE id = $1`, [leaveId]);
  if (!cur.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Leave-out not found');
  await requireVisibleHostel(client, accountId, caps, String(cur.rows[0].hostel_id));
  const from = String(cur.rows[0].status);
  if (!(LEAVE_NEXT[from] ?? []).includes(status)) {
    throw new TenantAccessError('LEAVE_STATUS_INVALID', `Cannot change ${from} to ${status}`);
  }
  const res = await client.query(
    `UPDATE hostel_leave_outs SET status = $2, decided_by = $3 WHERE id = $1 RETURNING id, starts_on, student_id, reason`,
    [leaveId, status, accountId],
  );
  if (!res.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Leave-out not found');
  const student = await client.query(
    `SELECT given_name, family_name FROM student_profiles WHERE id = $1`,
    [res.rows[0].student_id],
  );
  const name = student.rows[0]
    ? `${student.rows[0].given_name} ${student.rows[0].family_name}`.trim()
    : 'Boarder';
  await upsertSourcedCalendarEvent(client, accountId, {
    title: `Hostel leave-out · ${name} (${status})`,
    body: String(res.rows[0].reason ?? ''),
    eventDate: isoDate(res.rows[0].starts_on),
    sourceType: 'hostel_leave_out',
    sourceId: leaveId,
  });
  return { id: leaveId, status };
}

export async function listHostelLeaveOuts(client: PoolClient, accountId: string) {
  const caps = await requireHostelCap(client, accountId, 'canRead');
  let sql = `SELECT l.*, h.name AS hostel_name,
            trim(both from concat_ws(' ', sp.given_name, sp.family_name)) AS student_name,
            CASE WHEN l.status = 'out' AND l.ends_on < CURRENT_DATE THEN 'late' ELSE l.status END AS display_status
     FROM hostel_leave_outs l
     JOIN hostels h ON h.id = l.hostel_id
     JOIN student_profiles sp ON sp.id = l.student_id`;
  const params: unknown[] = [];
  if (caps.houseMaster && !caps.admin) {
    params.push(accountId);
    sql += ` WHERE l.hostel_id IN (SELECT hostel_id FROM hostel_house_masters WHERE account_id = $1)`;
  } else if (!caps.admin && (caps.formTeacher || caps.parent || caps.student)) {
    const studentIds = await visibleStudentIds(client, accountId, caps);
    if (!studentIds || studentIds.length === 0) return [];
    params.push(studentIds);
    sql += ` WHERE l.student_id = ANY($1::uuid[])`;
  }
  sql += ` ORDER BY l.starts_on DESC LIMIT 200`;
  const rows = await client.query(sql, params);
  return rows.rows.map((r) => ({
    id: String(r.id),
    hostelId: String(r.hostel_id),
    hostelName: String(r.hostel_name),
    studentId: String(r.student_id),
    studentName: String(r.student_name),
    startsOn: isoDate(r.starts_on),
    endsOn: isoDate(r.ends_on),
    reason: String(r.reason),
    status: String(r.display_status),
  }));
}

export async function studentHostelView(client: PoolClient, accountId: string, studentId: string) {
  await requireHostelCap(client, accountId, 'canRead');
  requireUuid(studentId, 'studentId');
  const caps = await hostelCaps(client, accountId);
  if (!caps.admin) {
    const allowed = await visibleStudentIds(client, accountId, caps);
    if (allowed && !allowed.includes(studentId)) {
      throw new TenantAccessError('HOSTEL_FORBIDDEN', 'Not allowed');
    }
  }
  const boarders = await listBoarders(client, accountId, {});
  const mine = boarders.filter((b) => b.studentId === studentId);
  const leave = await listHostelLeaveOuts(client, accountId);
  const visitors =
    isFamilyOnly(caps) ? [] : await listHostelVisitors(client, accountId);
  return {
    boarders: mine,
    leaveOuts: leave.filter((l) => l.studentId === studentId),
    visitors: visitors.filter((v) => v.studentId === studentId),
  };
}
