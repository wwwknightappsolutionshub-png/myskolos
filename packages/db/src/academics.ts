import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import {
  dateRangesOverlap,
  isIsoDate,
  pickWindowContainingDate,
  rangeContained,
} from './academics-rules.js';
import { getDefaultCampus, listCampuses } from './campuses.js';

export type AcademicYearStatus = 'draft' | 'active' | 'closed';
export type EducationStage = 'KG' | 'PRIMARY' | 'JSS' | 'SSS' | 'OTHER';

/** KG1–KG2, Pri 1–6, JSS 1–3, SSS 1–3, then name (arms). */
export function classLadderRank(name: string): number {
  const n = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
  const patterns: Array<[RegExp, number]> = [
    [/^kg(\d+)/, 0],
    [/^nursery(\d+)/, 0],
    [/^pri(?:mary)?(\d+)/, 10],
    [/^jss(\d+)/, 20],
    [/^js(\d+)/, 20],
    [/^sss(\d+)/, 30],
    [/^ss(\d+)/, 30],
  ];
  for (const [re, base] of patterns) {
    const m = n.match(re);
    if (m) return base + Number(m[1]);
  }
  return 1000;
}

export function compareClassLadderNames(a: string, b: string): number {
  const rank = classLadderRank(a) - classLadderRank(b);
  if (rank !== 0) return rank;
  return a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
}

export interface AcademicYear {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
  status: AcademicYearStatus;
  isCurrent: boolean;
}

export interface GradeLevel {
  id: string;
  code: string;
  displayName: string;
  educationStage: EducationStage;
  sequenceNo: number;
  active: boolean;
}

export interface ClassGroup {
  id: string;
  academicYearId: string;
  gradeLevelId: string;
  campusId: string;
  name: string;
  capacity: number | null;
  status: 'active' | 'inactive';
}

function isoDate(d: Date | string): string {
  if (typeof d === 'string') return d.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Local wall-calendar date (school admins enter start/end as calendar days). */
export function todayIsoDate(now: Date = new Date()): string {
  return isoDate(now);
}

export async function listAcademicYears(client: PoolClient): Promise<AcademicYear[]> {
  const result = await client.query(
    `SELECT id, name, starts_on, ends_on, status, is_current
     FROM academic_years ORDER BY starts_on DESC`,
  );
  return result.rows.map((r) => ({
    id: r.id,
    name: r.name,
    startsOn: isoDate(r.starts_on),
    endsOn: isoDate(r.ends_on),
    status: r.status,
    isCurrent: Boolean(r.is_current),
  }));
}

/**
 * At most one academic year may be `active`. Closed years are left alone;
 * any other previously-active year is demoted to `draft`.
 */
async function demoteOtherActiveYears(client: PoolClient, keepYearId: string): Promise<void> {
  await client.query(
    `UPDATE academic_years
     SET status = 'draft'
     WHERE status = 'active' AND id <> $1`,
    [keepYearId],
  );
}

export async function createAcademicYearRecord(
  client: PoolClient,
  accountId: string,
  input: { name: string; startsOn: string; endsOn: string; status?: AcademicYearStatus },
): Promise<AcademicYear> {
  const name = input.name.trim();
  if (!name || name.length > 100) {
    throw new TenantAccessError('ACADEMIC_YEAR_INVALID', 'name required');
  }
  if (input.endsOn < input.startsOn) {
    throw new TenantAccessError('ACADEMIC_YEAR_INVALID', 'endsOn must be on/after startsOn');
  }
  const status = input.status ?? 'draft';
  if (!['draft', 'active', 'closed'].includes(status)) {
    throw new TenantAccessError('ACADEMIC_YEAR_INVALID', 'invalid status');
  }
  const id = newId();
  await client.query('BEGIN');
  try {
    try {
      await client.query(
        `INSERT INTO academic_years (id, name, starts_on, ends_on, status, created_by)
         VALUES ($1,$2,$3::date,$4::date,$5,$6)`,
        [id, name, input.startsOn, input.endsOn, status, accountId],
      );
    } catch {
      throw new TenantAccessError('ACADEMIC_YEAR_DUPLICATE', 'Academic year name must be unique');
    }
    if (status === 'active') {
      await demoteOtherActiveYears(client, id);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
  const rows = await listAcademicYears(client);
  const created = rows.find((y) => y.id === id);
  if (!created) throw new TenantAccessError('ACADEMIC_YEAR_INVALID', 'create failed');
  return created;
}

export async function updateAcademicYear(
  client: PoolClient,
  yearId: string,
  patch: {
    name?: string;
    startsOn?: string;
    endsOn?: string;
    status?: AcademicYearStatus;
    isCurrent?: boolean;
  },
): Promise<AcademicYear> {
  const existing = await client.query(`SELECT * FROM academic_years WHERE id = $1`, [yearId]);
  if (!existing.rows[0]) throw new TenantAccessError('ACADEMIC_YEAR_NOT_FOUND', 'Not found');
  const row = existing.rows[0];
  const name = patch.name !== undefined ? patch.name.trim() : String(row.name);
  const startsOn = patch.startsOn ?? isoDate(row.starts_on);
  const endsOn = patch.endsOn ?? isoDate(row.ends_on);
  const status = patch.status ?? row.status;
  if (!name || endsOn < startsOn) {
    throw new TenantAccessError('ACADEMIC_YEAR_INVALID', 'Invalid year fields');
  }
  if (row.status === 'closed' && status !== 'closed') {
    throw new TenantAccessError('ACADEMIC_YEAR_TRANSITION', 'Closed years cannot reopen');
  }
  if (status === 'closed' && patch.isCurrent) {
    throw new TenantAccessError('ACADEMIC_YEAR_INVALID', 'Closed year cannot be current');
  }
  // Making a year current also makes it active when it was still draft.
  const nextStatus =
    patch.isCurrent === true && status === 'draft' ? 'active' : status;

  await client.query('BEGIN');
  try {
    if (patch.isCurrent === true) {
      await client.query(`UPDATE academic_years SET is_current = false WHERE is_current = true`);
    }
    await client.query(
      `UPDATE academic_years
       SET name = $2, starts_on = $3::date, ends_on = $4::date, status = $5,
           is_current = COALESCE($6, is_current)
       WHERE id = $1`,
      [
        yearId,
        name,
        startsOn,
        endsOn,
        nextStatus,
        patch.isCurrent === undefined ? null : patch.isCurrent,
      ],
    );
    // Only one active year at a time; other actives become draft (closed untouched).
    if (nextStatus === 'active') {
      await demoteOtherActiveYears(client, yearId);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    if (err instanceof TenantAccessError) throw err;
    throw new TenantAccessError('ACADEMIC_YEAR_DUPLICATE', 'Update conflict');
  }
  const years = await listAcademicYears(client);
  const updated = years.find((y) => y.id === yearId);
  if (!updated) throw new TenantAccessError('ACADEMIC_YEAR_NOT_FOUND', 'Not found');
  return updated;
}

/** Delete a year only when nothing still depends on it (fail closed). */
export async function deleteAcademicYear(client: PoolClient, yearId: string): Promise<void> {
  const existing = await client.query(`SELECT id, name FROM academic_years WHERE id = $1`, [yearId]);
  if (!existing.rows[0]) throw new TenantAccessError('ACADEMIC_YEAR_NOT_FOUND', 'Not found');

  const deps = await client.query<{
    terms: string;
    classes: string;
    offerings: string;
    enrolments: string;
    applications: string;
    attendance: string;
    form_teachers: string;
    teaching: string;
    assessments: string;
    results: string;
    fee_schedules: string;
    invoices: string;
  }>(
    `SELECT
       (SELECT count(*)::text FROM academic_terms WHERE academic_year_id = $1) AS terms,
       (SELECT count(*)::text FROM class_groups WHERE academic_year_id = $1) AS classes,
       (SELECT count(*)::text FROM class_subject_offerings WHERE academic_year_id = $1) AS offerings,
       (SELECT count(*)::text FROM student_enrolments WHERE academic_year_id = $1) AS enrolments,
       (SELECT count(*)::text FROM admission_applications WHERE academic_year_id = $1) AS applications,
       (SELECT count(*)::text FROM attendance_sessions WHERE academic_year_id = $1) AS attendance,
       (SELECT count(*)::text FROM form_teacher_assignments WHERE academic_year_id = $1) AS form_teachers,
       (SELECT count(*)::text FROM teaching_assignments WHERE academic_year_id = $1) AS teaching,
       (SELECT count(*)::text FROM assessment_definitions WHERE academic_year_id = $1) AS assessments,
       (SELECT count(*)::text FROM result_snapshots WHERE academic_year_id = $1) AS results,
       (SELECT count(*)::text FROM fee_schedules WHERE academic_year_id = $1) AS fee_schedules,
       (SELECT count(*)::text FROM student_invoices WHERE academic_year_id = $1) AS invoices`,
    [yearId],
  );
  const row = deps.rows[0]!;
  const blocking: string[] = [];
  if (Number(row.terms) > 0) blocking.push(`${row.terms} term(s)`);
  if (Number(row.classes) > 0) blocking.push(`${row.classes} class(es)`);
  if (Number(row.offerings) > 0) blocking.push(`${row.offerings} subject offering(s)`);
  if (Number(row.enrolments) > 0) blocking.push(`${row.enrolments} enrolment(s)`);
  if (Number(row.applications) > 0) blocking.push(`${row.applications} application(s)`);
  if (Number(row.attendance) > 0) blocking.push(`${row.attendance} attendance session(s)`);
  if (Number(row.form_teachers) > 0) blocking.push(`${row.form_teachers} form-teacher assignment(s)`);
  if (Number(row.teaching) > 0) blocking.push(`${row.teaching} teaching assignment(s)`);
  if (Number(row.assessments) > 0) blocking.push(`${row.assessments} assessment(s)`);
  if (Number(row.results) > 0) blocking.push(`${row.results} result snapshot(s)`);
  if (Number(row.fee_schedules) > 0) blocking.push(`${row.fee_schedules} fee schedule(s)`);
  if (Number(row.invoices) > 0) blocking.push(`${row.invoices} invoice(s)`);
  if (blocking.length > 0) {
    throw new TenantAccessError(
      'ACADEMIC_YEAR_IN_USE',
      `Cannot delete this year while it still has: ${blocking.join(', ')}. Remove those first.`,
    );
  }

  const result = await client.query(`DELETE FROM academic_years WHERE id = $1`, [yearId]);
  if ((result.rowCount ?? 0) === 0) {
    throw new TenantAccessError('ACADEMIC_YEAR_NOT_FOUND', 'Not found');
  }
}

export async function listGradeLevels(client: PoolClient): Promise<GradeLevel[]> {
  const result = await client.query(
    `SELECT id, code, display_name, education_stage, sequence_no, active
     FROM grade_levels ORDER BY sequence_no ASC`,
  );
  return result.rows.map((r) => ({
    id: r.id,
    code: r.code,
    displayName: r.display_name,
    educationStage: r.education_stage,
    sequenceNo: Number(r.sequence_no),
    active: Boolean(r.active),
  }));
}

/** Nigerian school default grade ladder (attachment-aligned). Stage uses MDS enum (KG not "Nursery"). */
export const DEFAULT_GRADE_LEVELS: ReadonlyArray<{
  code: string;
  displayName: string;
  educationStage: EducationStage;
  sequenceNo: number;
}> = [
  { code: 'kg1', displayName: 'KG 1', educationStage: 'KG', sequenceNo: 1 },
  { code: 'kg2', displayName: 'KG 2', educationStage: 'KG', sequenceNo: 2 },
  { code: 'pri1', displayName: 'Primary 1', educationStage: 'PRIMARY', sequenceNo: 3 },
  { code: 'pri2', displayName: 'Primary 2', educationStage: 'PRIMARY', sequenceNo: 4 },
  { code: 'pri3', displayName: 'Primary 3', educationStage: 'PRIMARY', sequenceNo: 5 },
  { code: 'pri4', displayName: 'Primary 4', educationStage: 'PRIMARY', sequenceNo: 6 },
  { code: 'pri5', displayName: 'Primary 5', educationStage: 'PRIMARY', sequenceNo: 7 },
  { code: 'pri6', displayName: 'Primary 6', educationStage: 'PRIMARY', sequenceNo: 8 },
  { code: 'jss1', displayName: 'JSS 1', educationStage: 'JSS', sequenceNo: 9 },
  { code: 'jss2', displayName: 'JSS 2', educationStage: 'JSS', sequenceNo: 10 },
  { code: 'jss3', displayName: 'JSS 3', educationStage: 'JSS', sequenceNo: 11 },
  { code: 'sss1', displayName: 'SSS 1', educationStage: 'SSS', sequenceNo: 12 },
  { code: 'sss2', displayName: 'SSS 2', educationStage: 'SSS', sequenceNo: 13 },
  { code: 'sss3', displayName: 'SSS 3', educationStage: 'SSS', sequenceNo: 14 },
];

/**
 * Insert default grade levels when the school has none.
 * Does not re-seed after intentional wipe — only when the table is empty.
 */
export async function ensureDefaultGradeLevels(
  client: PoolClient,
  createdByAccountId?: string | null,
): Promise<{ inserted: number }> {
  const count = await client.query<{ c: string }>(`SELECT count(*)::text AS c FROM grade_levels`);
  if (Number(count.rows[0]?.c ?? 0) > 0) {
    return { inserted: 0 };
  }
  let inserted = 0;
  for (const g of DEFAULT_GRADE_LEVELS) {
    await client.query(
      `INSERT INTO grade_levels (id, code, display_name, education_stage, sequence_no, active, created_by)
       VALUES ($1,$2,$3,$4,$5,true,$6)`,
      [newId(), g.code, g.displayName, g.educationStage, g.sequenceNo, createdByAccountId ?? null],
    );
    inserted += 1;
  }
  return { inserted };
}

/**
 * Default class + single “A” arm per grade (attachment: KG 1A / kg1-a … SSS 3A / sss3-a).
 * Runs only when the chosen academic year has no class groups yet, and campus + year exist.
 */
export async function ensureDefaultClassesAndArms(
  client: PoolClient,
  createdByAccountId?: string | null,
): Promise<{ classesInserted: number; armsInserted: number }> {
  await ensureDefaultGradeLevels(client, createdByAccountId);

  const years = await listAcademicYears(client);
  if (years.length === 0) {
    return { classesInserted: 0, armsInserted: 0 };
  }
  const year = years.find((y) => y.isCurrent) ?? years[0]!;

  const campus =
    (await getDefaultCampus(client)) ??
    (await listCampuses(client)).find((c) => c.status === 'active') ??
    null;
  if (!campus) {
    return { classesInserted: 0, armsInserted: 0 };
  }

  const existing = await listClassGroups(client, { academicYearId: year.id });
  if (existing.length > 0) {
    return { classesInserted: 0, armsInserted: 0 };
  }

  // First-time school setup only. Never auto-clone KG–SSS for every new "current"
  // year — that produced duplicate ladders (same JSS 1 / Primary 1 names per year).
  const anySchoolClass = await client.query(`SELECT 1 FROM class_groups LIMIT 1`);
  if (anySchoolClass.rows[0]) {
    return { classesInserted: 0, armsInserted: 0 };
  }

  const grades = (await listGradeLevels(client)).filter((g) => g.active);
  let classesInserted = 0;
  let armsInserted = 0;
  const createdBy = createdByAccountId ?? null;

  for (const g of grades) {
    const classId = newId();
    await client.query(
      `INSERT INTO class_groups (
         id, academic_year_id, grade_level_id, campus_id, name, capacity, status, created_by
       ) VALUES ($1,$2,$3,$4,$5,NULL,'active',$6)`,
      [classId, year.id, g.id, campus.id, g.displayName, createdBy],
    );
    classesInserted += 1;

    const armId = newId();
    const armCode = `${g.code}-a`;
    const armName = `${g.displayName}A`;
    await client.query(
      `INSERT INTO class_arms (id, class_group_id, code, name, room, capacity, status, created_by)
       VALUES ($1,$2,$3,$4,NULL,NULL,'active',$5)`,
      [armId, classId, armCode, armName, createdBy],
    );
    armsInserted += 1;
  }

  return { classesInserted, armsInserted };
}

export async function createGradeLevel(
  client: PoolClient,
  accountId: string,
  input: {
    code: string;
    displayName: string;
    educationStage: EducationStage;
    sequenceNo: number;
  },
): Promise<GradeLevel> {
  const code = input.code.trim();
  const displayName = input.displayName.trim();
  if (!code || !displayName) {
    throw new TenantAccessError('GRADE_INVALID', 'code and displayName required');
  }
  if (!['KG', 'PRIMARY', 'JSS', 'SSS', 'OTHER'].includes(input.educationStage)) {
    throw new TenantAccessError('GRADE_INVALID', 'invalid educationStage');
  }
  if (!Number.isInteger(input.sequenceNo) || input.sequenceNo < 0) {
    throw new TenantAccessError('GRADE_INVALID', 'sequenceNo must be a non-negative integer');
  }
  const id = newId();
  try {
    await client.query(
      `INSERT INTO grade_levels (id, code, display_name, education_stage, sequence_no, created_by)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [id, code, displayName, input.educationStage, input.sequenceNo, accountId],
    );
  } catch {
    throw new TenantAccessError('GRADE_DUPLICATE', 'code or sequence already exists');
  }
  const all = await listGradeLevels(client);
  const created = all.find((g) => g.id === id);
  if (!created) throw new TenantAccessError('GRADE_INVALID', 'create failed');
  return created;
}

export async function updateGradeLevel(
  client: PoolClient,
  gradeId: string,
  patch: {
    displayName?: string;
    educationStage?: EducationStage;
    sequenceNo?: number;
    active?: boolean;
  },
): Promise<GradeLevel> {
  const existing = await client.query(`SELECT * FROM grade_levels WHERE id = $1`, [gradeId]);
  if (!existing.rows[0]) throw new TenantAccessError('GRADE_NOT_FOUND', 'Not found');
  const row = existing.rows[0];
  const displayName =
    patch.displayName !== undefined ? patch.displayName.trim() : String(row.display_name);
  const educationStage = patch.educationStage ?? row.education_stage;
  const sequenceNo = patch.sequenceNo ?? Number(row.sequence_no);
  const active = patch.active ?? Boolean(row.active);
  try {
    await client.query(
      `UPDATE grade_levels
       SET display_name = $2, education_stage = $3, sequence_no = $4, active = $5
       WHERE id = $1`,
      [gradeId, displayName, educationStage, sequenceNo, active],
    );
  } catch {
    throw new TenantAccessError('GRADE_DUPLICATE', 'sequence conflict');
  }
  const all = await listGradeLevels(client);
  const updated = all.find((g) => g.id === gradeId);
  if (!updated) throw new TenantAccessError('GRADE_NOT_FOUND', 'Not found');
  return updated;
}

/** Delete a grade only when no classes or applications reference it. */
export async function deleteGradeLevel(client: PoolClient, gradeId: string): Promise<void> {
  const existing = await client.query(`SELECT id FROM grade_levels WHERE id = $1`, [gradeId]);
  if (!existing.rows[0]) throw new TenantAccessError('GRADE_NOT_FOUND', 'Not found');

  const deps = await client.query<{ classes: string; applications: string }>(
    `SELECT
       (SELECT count(*)::text FROM class_groups WHERE grade_level_id = $1) AS classes,
       (SELECT count(*)::text FROM admission_applications WHERE intended_grade_level_id = $1) AS applications`,
    [gradeId],
  );
  const row = deps.rows[0]!;
  const blocking: string[] = [];
  if (Number(row.classes) > 0) blocking.push(`${row.classes} class(es)`);
  if (Number(row.applications) > 0) blocking.push(`${row.applications} application(s)`);
  if (blocking.length > 0) {
    throw new TenantAccessError(
      'GRADE_IN_USE',
      `Cannot delete this grade while it still has: ${blocking.join(', ')}. Deactivate it instead, or remove those first.`,
    );
  }

  const result = await client.query(`DELETE FROM grade_levels WHERE id = $1`, [gradeId]);
  if ((result.rowCount ?? 0) === 0) {
    throw new TenantAccessError('GRADE_NOT_FOUND', 'Not found');
  }
}

export async function listClassGroups(
  client: PoolClient,
  filter?: { academicYearId?: string; campusId?: string },
): Promise<ClassGroup[]> {
  const params: string[] = [];
  const where: string[] = [];
  let sql = `SELECT c.id, c.academic_year_id, c.grade_level_id, c.campus_id, c.name, c.capacity, c.status
             FROM class_groups c
             LEFT JOIN grade_levels g ON g.id = c.grade_level_id`;
  if (filter?.academicYearId) {
    params.push(filter.academicYearId);
    where.push(`c.academic_year_id = $${params.length}`);
  }
  if (filter?.campusId) {
    params.push(filter.campusId);
    where.push(`c.campus_id = $${params.length}`);
  }
  if (where.length) sql += ` WHERE ${where.join(' AND ')}`;
  sql += ` ORDER BY COALESCE(g.sequence_no, 2147483647) ASC, c.name ASC`;
  const result = await client.query(sql, params);
  return result.rows.map((r) => ({
    id: r.id,
    academicYearId: r.academic_year_id,
    gradeLevelId: r.grade_level_id,
    campusId: r.campus_id,
    name: r.name,
    capacity: r.capacity == null ? null : Number(r.capacity),
    status: r.status === 'inactive' ? 'inactive' : 'active',
  }));
}

export async function createClassGroup(
  client: PoolClient,
  accountId: string,
  input: {
    academicYearId: string;
    gradeLevelId: string;
    name: string;
    capacity?: number | null;
    campusId?: string | null;
  },
): Promise<ClassGroup> {
  const name = input.name.trim();
  if (!name) throw new TenantAccessError('CLASS_INVALID', 'name required');
  const year = await client.query(`SELECT id FROM academic_years WHERE id = $1`, [
    input.academicYearId,
  ]);
  if (!year.rows[0]) throw new TenantAccessError('CLASS_INVALID', 'academic year not found');
  const grade = await client.query(`SELECT id FROM grade_levels WHERE id = $1`, [
    input.gradeLevelId,
  ]);
  if (!grade.rows[0]) throw new TenantAccessError('CLASS_INVALID', 'grade level not found');
  if (input.capacity != null && input.capacity <= 0) {
    throw new TenantAccessError('CLASS_INVALID', 'capacity must be positive');
  }
  let campusId = input.campusId?.trim() || '';
  if (!campusId) {
    const def = await client.query(
      `SELECT id FROM campuses WHERE is_default = true AND status = 'active' LIMIT 1`,
    );
    campusId = String(def.rows[0]?.id ?? '');
  }
  if (!campusId) throw new TenantAccessError('CLASS_CAMPUS_REQUIRED', 'No default campus');
  const campus = await client.query(`SELECT id, status FROM campuses WHERE id = $1`, [campusId]);
  if (!campus.rows[0] || campus.rows[0].status !== 'active') {
    throw new TenantAccessError('CLASS_CAMPUS_INACTIVE', 'Campus must be active');
  }
  const id = newId();
  try {
    await client.query(
      `INSERT INTO class_groups (
         id, academic_year_id, grade_level_id, campus_id, name, capacity, status, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,'active',$7)`,
      [
        id,
        input.academicYearId,
        input.gradeLevelId,
        campusId,
        name,
        input.capacity ?? null,
        accountId,
      ],
    );
  } catch {
    throw new TenantAccessError(
      'CLASS_DUPLICATE',
      'class name already exists for campus/year/grade',
    );
  }
  const all = await listClassGroups(client, { academicYearId: input.academicYearId });
  const created = all.find((c) => c.id === id);
  if (!created) throw new TenantAccessError('CLASS_INVALID', 'create failed');
  return created;
}

export async function deleteClassGroup(client: PoolClient, classId: string): Promise<void> {
  try {
    const result = await client.query(`DELETE FROM class_groups WHERE id = $1`, [classId]);
    if ((result.rowCount ?? 0) === 0) {
      throw new TenantAccessError('CLASS_NOT_FOUND', 'Not found');
    }
  } catch (err) {
    if (err instanceof TenantAccessError) throw err;
    throw new TenantAccessError('CLASS_IN_USE', 'Class is referenced by subject offerings');
  }
}

export type TermStatus = 'draft' | 'active' | 'closed';

export interface AcademicTerm {
  id: string;
  academicYearId: string;
  name: string;
  startsOn: string;
  endsOn: string;
  sequenceNo: number;
  status: TermStatus;
  isCurrent: boolean;
}

export interface Subject {
  id: string;
  code: string;
  name: string;
  subjectGroup: string | null;
  active: boolean;
}

export interface ClassSubjectOffering {
  id: string;
  classGroupId: string;
  subjectId: string;
  academicYearId: string;
}

function mapTerm(r: {
  id: string;
  academic_year_id: string;
  name: string;
  starts_on: Date | string;
  ends_on: Date | string;
  sequence_no: number;
  status: TermStatus;
  is_current: boolean;
}): AcademicTerm {
  return {
    id: r.id,
    academicYearId: r.academic_year_id,
    name: r.name,
    startsOn: isoDate(r.starts_on),
    endsOn: isoDate(r.ends_on),
    sequenceNo: Number(r.sequence_no),
    status: r.status,
    isCurrent: Boolean(r.is_current),
  };
}

export async function listAcademicTerms(
  client: PoolClient,
  filter?: { academicYearId?: string },
): Promise<AcademicTerm[]> {
  const params: string[] = [];
  let sql = `SELECT id, academic_year_id, name, starts_on, ends_on, sequence_no, status, is_current
     FROM academic_terms`;
  if (filter?.academicYearId) {
    params.push(filter.academicYearId);
    sql += ` WHERE academic_year_id = $1`;
  }
  sql += ` ORDER BY academic_year_id, sequence_no ASC`;
  const result = await client.query(sql, params);
  return result.rows.map(mapTerm);
}

export async function getAcademicTerm(client: PoolClient, termId: string): Promise<AcademicTerm> {
  const result = await client.query(
    `SELECT id, academic_year_id, name, starts_on, ends_on, sequence_no, status, is_current
     FROM academic_terms WHERE id = $1`,
    [termId],
  );
  if (!result.rows[0]) throw new TenantAccessError('TERM_NOT_FOUND', 'Not found');
  return mapTerm(result.rows[0]);
}

async function loadYearBounds(
  client: PoolClient,
  yearId: string,
): Promise<{ startsOn: string; endsOn: string; status: AcademicYearStatus }> {
  const year = await client.query(
    `SELECT starts_on, ends_on, status FROM academic_years WHERE id = $1`,
    [yearId],
  );
  if (!year.rows[0]) throw new TenantAccessError('TERM_INVALID', 'academic year not found');
  return {
    startsOn: isoDate(year.rows[0].starts_on),
    endsOn: isoDate(year.rows[0].ends_on),
    status: year.rows[0].status,
  };
}

async function assertNoTermOverlap(
  client: PoolClient,
  yearId: string,
  startsOn: string,
  endsOn: string,
  excludeId?: string,
): Promise<void> {
  const siblings = await listAcademicTerms(client, { academicYearId: yearId });
  for (const t of siblings) {
    if (excludeId && t.id === excludeId) continue;
    if (dateRangesOverlap(startsOn, endsOn, t.startsOn, t.endsOn)) {
      throw new TenantAccessError('TERM_OVERLAP', 'Term dates overlap another term in this year');
    }
  }
}

export async function createAcademicTerm(
  client: PoolClient,
  accountId: string,
  input: {
    academicYearId: string;
    name: string;
    startsOn: string;
    endsOn: string;
    sequenceNo: number;
    status?: TermStatus;
  },
): Promise<AcademicTerm> {
  const name = input.name.trim();
  if (!name || name.length > 100) throw new TenantAccessError('TERM_INVALID', 'name required');
  if (!isIsoDate(input.startsOn) || !isIsoDate(input.endsOn)) {
    throw new TenantAccessError('TERM_INVALID', 'dates must be YYYY-MM-DD');
  }
  if (input.endsOn < input.startsOn) {
    throw new TenantAccessError('TERM_INVALID', 'endsOn must be on/after startsOn');
  }
  if (!Number.isInteger(input.sequenceNo) || input.sequenceNo < 1) {
    throw new TenantAccessError('TERM_INVALID', 'sequenceNo must be a positive integer');
  }
  const status = input.status ?? 'draft';
  if (!['draft', 'active', 'closed'].includes(status)) {
    throw new TenantAccessError('TERM_INVALID', 'invalid status');
  }
  const year = await loadYearBounds(client, input.academicYearId);
  if (year.status === 'closed') {
    throw new TenantAccessError('TERM_YEAR_CLOSED', 'Cannot add terms to a closed year');
  }
  if (!rangeContained(input.startsOn, input.endsOn, year.startsOn, year.endsOn)) {
    throw new TenantAccessError(
      'TERM_OUTSIDE_YEAR',
      'Term dates must sit inside the academic year',
    );
  }
  await assertNoTermOverlap(client, input.academicYearId, input.startsOn, input.endsOn);
  const id = newId();
  try {
    await client.query(
      `INSERT INTO academic_terms
        (id, academic_year_id, name, starts_on, ends_on, sequence_no, status, created_by)
       VALUES ($1,$2,$3,$4::date,$5::date,$6,$7,$8)`,
      [
        id,
        input.academicYearId,
        name,
        input.startsOn,
        input.endsOn,
        input.sequenceNo,
        status,
        accountId,
      ],
    );
  } catch {
    throw new TenantAccessError(
      'TERM_DUPLICATE',
      'Term name or sequence already exists for this year',
    );
  }
  return getAcademicTerm(client, id);
}

export async function updateAcademicTerm(
  client: PoolClient,
  termId: string,
  patch: {
    name?: string;
    startsOn?: string;
    endsOn?: string;
    sequenceNo?: number;
    status?: TermStatus;
    isCurrent?: boolean;
  },
): Promise<AcademicTerm> {
  const existing = await client.query(`SELECT * FROM academic_terms WHERE id = $1`, [termId]);
  if (!existing.rows[0]) throw new TenantAccessError('TERM_NOT_FOUND', 'Not found');
  const row = existing.rows[0];
  const name = patch.name !== undefined ? patch.name.trim() : String(row.name);
  const startsOn = patch.startsOn ?? isoDate(row.starts_on);
  const endsOn = patch.endsOn ?? isoDate(row.ends_on);
  const sequenceNo = patch.sequenceNo ?? Number(row.sequence_no);
  const status = patch.status ?? row.status;
  if (!name || !isIsoDate(startsOn) || !isIsoDate(endsOn) || endsOn < startsOn) {
    throw new TenantAccessError('TERM_INVALID', 'Invalid term fields');
  }
  if (!Number.isInteger(sequenceNo) || sequenceNo < 1) {
    throw new TenantAccessError('TERM_INVALID', 'sequenceNo must be a positive integer');
  }
  if (row.status === 'closed' && status !== 'closed') {
    throw new TenantAccessError('TERM_TRANSITION', 'Closed terms cannot reopen');
  }
  if (status === 'closed' && patch.isCurrent) {
    throw new TenantAccessError('TERM_INVALID', 'Closed term cannot be current');
  }
  const year = await loadYearBounds(client, row.academic_year_id);
  if (!rangeContained(startsOn, endsOn, year.startsOn, year.endsOn)) {
    throw new TenantAccessError(
      'TERM_OUTSIDE_YEAR',
      'Term dates must sit inside the academic year',
    );
  }
  await assertNoTermOverlap(client, row.academic_year_id, startsOn, endsOn, termId);
  // Making a term current also makes it active when it was still draft.
  const nextStatus =
    patch.isCurrent === true && status === 'draft' ? 'active' : status;

  await client.query('BEGIN');
  try {
    if (patch.isCurrent === true) {
      // School-wide single current term (still satisfies one-per-year).
      await client.query(
        `UPDATE academic_terms SET is_current = false WHERE is_current = true AND id <> $1`,
        [termId],
      );
    }
    await client.query(
      `UPDATE academic_terms
       SET name = $2, starts_on = $3::date, ends_on = $4::date, sequence_no = $5, status = $6,
           is_current = COALESCE($7, is_current)
       WHERE id = $1`,
      [
        termId,
        name,
        startsOn,
        endsOn,
        sequenceNo,
        nextStatus,
        patch.isCurrent === undefined ? null : patch.isCurrent,
      ],
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    if (err instanceof TenantAccessError) throw err;
    throw new TenantAccessError('TERM_DUPLICATE', 'Update conflict');
  }
  return getAcademicTerm(client, termId);
}

/**
 * Auto-mark the year/term whose start–end window contains today as current
 * (and promote draft → active). If nothing matches today, leave flags alone
 * so a manual “Make current” still sticks outside the date window.
 */
export async function reconcileCurrentCalendarByDate(
  client: PoolClient,
  today: string = todayIsoDate(),
): Promise<void> {
  if (!isIsoDate(today)) return;

  const years = await listAcademicYears(client);
  const yearId = pickWindowContainingDate(
    years
      .filter((y) => y.status !== 'closed')
      .map((y) => ({ id: y.id, startsOn: y.startsOn, endsOn: y.endsOn })),
    today,
  );
  if (yearId) {
    const y = years.find((x) => x.id === yearId)!;
    const needsCurrent = !y.isCurrent;
    const needsActive = y.status === 'draft';
    const extraActives = years.some((x) => x.id !== yearId && x.status === 'active');
    if (needsCurrent || needsActive || extraActives) {
      await updateAcademicYear(client, yearId, {
        isCurrent: true,
        status: 'active',
      });
    }
  } else {
    // No year contains today — still keep at most one active year.
    const actives = years.filter((y) => y.status === 'active');
    if (actives.length > 1) {
      const keep = actives.find((y) => y.isCurrent) ?? actives[0]!;
      await demoteOtherActiveYears(client, keep.id);
    }
  }

  const terms = await listAcademicTerms(client);
  const termId = pickWindowContainingDate(
    terms
      .filter((t) => t.status !== 'closed')
      .map((t) => ({ id: t.id, startsOn: t.startsOn, endsOn: t.endsOn })),
    today,
  );
  if (termId) {
    const t = terms.find((x) => x.id === termId)!;
    if (!t.isCurrent || t.status === 'draft') {
      await updateAcademicTerm(client, termId, {
        isCurrent: true,
        ...(t.status === 'draft' ? { status: 'active' as const } : {}),
      });
    }
  }
}

/** Delete a term only when nothing still depends on it (fail closed). */
export async function deleteAcademicTerm(client: PoolClient, termId: string): Promise<void> {
  const existing = await client.query(`SELECT id FROM academic_terms WHERE id = $1`, [termId]);
  if (!existing.rows[0]) throw new TenantAccessError('TERM_NOT_FOUND', 'Not found');

  const deps = await client.query<{
    assessments: string;
    results: string;
    fee_schedules: string;
    invoices: string;
  }>(
    `SELECT
       (SELECT count(*)::text FROM assessment_definitions WHERE academic_term_id = $1) AS assessments,
       (SELECT count(*)::text FROM result_snapshots WHERE academic_term_id = $1) AS results,
       (SELECT count(*)::text FROM fee_schedules WHERE academic_term_id = $1) AS fee_schedules,
       (SELECT count(*)::text FROM student_invoices WHERE academic_term_id = $1) AS invoices`,
    [termId],
  );
  const row = deps.rows[0]!;
  const blocking: string[] = [];
  if (Number(row.assessments) > 0) blocking.push(`${row.assessments} assessment(s)`);
  if (Number(row.results) > 0) blocking.push(`${row.results} result snapshot(s)`);
  if (Number(row.fee_schedules) > 0) blocking.push(`${row.fee_schedules} fee schedule(s)`);
  if (Number(row.invoices) > 0) blocking.push(`${row.invoices} invoice(s)`);
  if (blocking.length > 0) {
    throw new TenantAccessError(
      'TERM_IN_USE',
      `Cannot delete this term while it still has: ${blocking.join(', ')}. Remove those first.`,
    );
  }

  const result = await client.query(`DELETE FROM academic_terms WHERE id = $1`, [termId]);
  if ((result.rowCount ?? 0) === 0) {
    throw new TenantAccessError('TERM_NOT_FOUND', 'Not found');
  }
}

/**
 * School-local default catalogue for MySkolOS class ladder (KG 1–SSS 3).
 * Sources (engineering seed only — not an official curriculum or WAEC claim):
 * - Wikipedia “Education in Nigeria” (primary / JSS / SSS subject overview)
 * - NERDC revised Basic & Senior Secondary education curriculum offerings
 * Schools may edit or deactivate afterward. Missing codes are filled on list;
 * existing rows (same code) are left unchanged.
 */
export const DEFAULT_SUBJECTS: ReadonlyArray<{
  code: string;
  name: string;
  subjectGroup: string;
}> = [
  // Cross-stage / early years + core
  { code: 'LITCY', name: 'Literacy', subjectGroup: 'Early years' },
  { code: 'NUM', name: 'Numeracy', subjectGroup: 'Early years' },
  { code: 'SOCH', name: 'Social Habits', subjectGroup: 'Early years' },
  { code: 'ENG', name: 'English Language', subjectGroup: 'Core' },
  { code: 'ENGST', name: 'English Studies', subjectGroup: 'Core' },
  { code: 'MATH', name: 'Mathematics', subjectGroup: 'Core' },
  { code: 'GMAT', name: 'General Mathematics', subjectGroup: 'Core' },
  { code: 'PHE', name: 'Physical & Health Education', subjectGroup: 'Core' },
  { code: 'CIVIC', name: 'Civic Education', subjectGroup: 'Core' },
  { code: 'CCHS', name: 'Citizenship and Heritage Studies', subjectGroup: 'Core' },
  { code: 'SCS', name: 'Social and Citizenship Studies', subjectGroup: 'Humanities' },
  { code: 'SOST', name: 'Social Studies', subjectGroup: 'Humanities' },
  { code: 'NHIST', name: 'Nigerian History', subjectGroup: 'Humanities' },
  { code: 'CCA', name: 'Cultural & Creative Arts', subjectGroup: 'Arts' },
  // Languages (one Nigerian language typically chosen per school)
  { code: 'HAU', name: 'Hausa', subjectGroup: 'Languages' },
  { code: 'IGB', name: 'Igbo', subjectGroup: 'Languages' },
  { code: 'YOR', name: 'Yoruba', subjectGroup: 'Languages' },
  { code: 'FRE', name: 'French', subjectGroup: 'Languages' },
  { code: 'ARA', name: 'Arabic', subjectGroup: 'Languages' },
  { code: 'LIT', name: 'Literature in English', subjectGroup: 'Languages' },
  // Religious
  { code: 'CRS', name: 'Christian Religious Studies', subjectGroup: 'Religious' },
  { code: 'IS', name: 'Islamic Studies', subjectGroup: 'Religious' },
  // Sciences & technology (primary → senior)
  { code: 'BSCI', name: 'Basic Science', subjectGroup: 'Sciences' },
  { code: 'BST', name: 'Basic Science and Technology', subjectGroup: 'Sciences' },
  { code: 'ISCI', name: 'Intermediate Science', subjectGroup: 'Sciences' },
  { code: 'COMP', name: 'Computer Studies', subjectGroup: 'Technology' },
  { code: 'BDL', name: 'Basic Digital Literacy', subjectGroup: 'Technology' },
  { code: 'DIGI', name: 'Digital Technologies', subjectGroup: 'Technology' },
  { code: 'BIO', name: 'Biology', subjectGroup: 'Sciences' },
  { code: 'CHEM', name: 'Chemistry', subjectGroup: 'Sciences' },
  { code: 'PHY', name: 'Physics', subjectGroup: 'Sciences' },
  { code: 'FMATH', name: 'Further Mathematics', subjectGroup: 'Sciences' },
  { code: 'AGR', name: 'Agricultural Science', subjectGroup: 'Sciences' },
  { code: 'GEO', name: 'Geography', subjectGroup: 'Sciences' },
  { code: 'HE', name: 'Health Education', subjectGroup: 'Sciences' },
  { code: 'PE', name: 'Physical Education', subjectGroup: 'Sciences' },
  { code: 'FNU', name: 'Foods & Nutrition', subjectGroup: 'Sciences' },
  { code: 'TD', name: 'Technical Drawing', subjectGroup: 'Technology' },
  { code: 'PVS', name: 'Pre-vocational Studies', subjectGroup: 'Technology' },
  // Humanities / Business
  { code: 'GOV', name: 'Government', subjectGroup: 'Humanities' },
  { code: 'ECO', name: 'Economics', subjectGroup: 'Business' },
  { code: 'ACC', name: 'Financial Accounting', subjectGroup: 'Business' },
  { code: 'COM', name: 'Commerce', subjectGroup: 'Business' },
  { code: 'MKT', name: 'Marketing', subjectGroup: 'Business' },
  { code: 'BSTU', name: 'Business Studies', subjectGroup: 'Business' },
  { code: 'BUSED', name: 'Business Education', subjectGroup: 'Business' },
  // Arts / Home
  { code: 'VA', name: 'Visual Arts', subjectGroup: 'Arts' },
  { code: 'FINE', name: 'Fine Arts', subjectGroup: 'Arts' },
  { code: 'MUS', name: 'Music', subjectGroup: 'Arts' },
  { code: 'HM', name: 'Home Management', subjectGroup: 'Arts' },
  { code: 'HECO', name: 'Home Economics', subjectGroup: 'Arts' },
  // Trade electives (NERDC sample trade set — school picks offerings)
  { code: 'CAT', name: 'Catering Craft Practice', subjectGroup: 'Trade' },
  { code: 'SOLAR', name: 'Solar PV Installation & Maintenance', subjectGroup: 'Trade' },
  { code: 'FASH', name: 'Fashion Design & Garment Making', subjectGroup: 'Trade' },
  { code: 'LIVE', name: 'Livestock Farming', subjectGroup: 'Trade' },
  { code: 'BEAU', name: 'Beauty & Cosmetology', subjectGroup: 'Trade' },
  { code: 'CHGSM', name: 'Computer Hardware & GSM Repairs', subjectGroup: 'Trade' },
  { code: 'HORT', name: 'Horticulture & Crop Production', subjectGroup: 'Trade' },
];

/**
 * Ensure NERDC/Wikipedia-inspired defaults exist in the school catalogue.
 * Inserts any missing codes; never overwrites a school’s existing subject row.
 */
export async function ensureDefaultSubjects(
  client: PoolClient,
  createdByAccountId?: string | null,
): Promise<{ inserted: number }> {
  const existing = await client.query<{ code: string }>(`SELECT code FROM subjects`);
  const have = new Set(existing.rows.map((r) => String(r.code).toLowerCase()));
  let inserted = 0;
  for (const s of DEFAULT_SUBJECTS) {
    if (have.has(s.code.toLowerCase())) continue;
    try {
      await client.query(
        `INSERT INTO subjects (id, code, name, subject_group, active, created_by)
         VALUES ($1,$2,$3,$4,true,$5)`,
        [newId(), s.code, s.name, s.subjectGroup, createdByAccountId ?? null],
      );
      have.add(s.code.toLowerCase());
      inserted += 1;
    } catch {
      // Concurrent insert / unique race — treat as already present.
    }
  }
  return { inserted };
}

export async function listSubjects(client: PoolClient): Promise<Subject[]> {
  const result = await client.query(
    `SELECT id, code, name, subject_group, active FROM subjects ORDER BY lower(code) ASC`,
  );
  return result.rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    subjectGroup: r.subject_group,
    active: Boolean(r.active),
  }));
}

export async function createSubject(
  client: PoolClient,
  accountId: string,
  input: { code: string; name: string; subjectGroup?: string | null },
): Promise<Subject> {
  const code = input.code.trim();
  const name = input.name.trim();
  const subjectGroup = input.subjectGroup?.trim() ? input.subjectGroup.trim() : null;
  if (!code || code.length > 32) throw new TenantAccessError('SUBJECT_INVALID', 'code required');
  if (!name || name.length > 120) throw new TenantAccessError('SUBJECT_INVALID', 'name required');
  const id = newId();
  try {
    await client.query(
      `INSERT INTO subjects (id, code, name, subject_group, created_by) VALUES ($1,$2,$3,$4,$5)`,
      [id, code, name, subjectGroup, accountId],
    );
  } catch {
    throw new TenantAccessError('SUBJECT_DUPLICATE', 'Subject code must be unique in this school');
  }
  const all = await listSubjects(client);
  const created = all.find((s) => s.id === id);
  if (!created) throw new TenantAccessError('SUBJECT_INVALID', 'create failed');
  return created;
}

export async function updateSubject(
  client: PoolClient,
  subjectId: string,
  patch: { name?: string; subjectGroup?: string | null; active?: boolean },
): Promise<Subject> {
  const existing = await client.query(`SELECT * FROM subjects WHERE id = $1`, [subjectId]);
  if (!existing.rows[0]) throw new TenantAccessError('SUBJECT_NOT_FOUND', 'Not found');
  const row = existing.rows[0];
  const name = patch.name !== undefined ? patch.name.trim() : String(row.name);
  const subjectGroup =
    patch.subjectGroup !== undefined
      ? patch.subjectGroup?.trim()
        ? patch.subjectGroup.trim()
        : null
      : row.subject_group;
  const active = patch.active ?? Boolean(row.active);
  if (!name) throw new TenantAccessError('SUBJECT_INVALID', 'name required');
  await client.query(
    `UPDATE subjects SET name = $2, subject_group = $3, active = $4, updated_at = now() WHERE id = $1`,
    [subjectId, name, subjectGroup, active],
  );
  const all = await listSubjects(client);
  const updated = all.find((s) => s.id === subjectId);
  if (!updated) throw new TenantAccessError('SUBJECT_NOT_FOUND', 'Not found');
  return updated;
}

export async function listClassSubjectOfferings(
  client: PoolClient,
  filter?: { classGroupId?: string; academicYearId?: string },
): Promise<ClassSubjectOffering[]> {
  const clauses: string[] = [];
  const params: string[] = [];
  if (filter?.classGroupId) {
    params.push(filter.classGroupId);
    clauses.push(`class_group_id = $${params.length}`);
  }
  if (filter?.academicYearId) {
    params.push(filter.academicYearId);
    clauses.push(`academic_year_id = $${params.length}`);
  }
  const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '';
  const result = await client.query(
    `SELECT id, class_group_id, subject_id, academic_year_id
     FROM class_subject_offerings${where} ORDER BY created_at ASC`,
    params,
  );
  return result.rows.map((r) => ({
    id: r.id,
    classGroupId: r.class_group_id,
    subjectId: r.subject_id,
    academicYearId: r.academic_year_id,
  }));
}

export async function createClassSubjectOffering(
  client: PoolClient,
  accountId: string,
  input: { classGroupId: string; subjectId: string },
): Promise<ClassSubjectOffering> {
  const klass = await client.query(`SELECT id, academic_year_id FROM class_groups WHERE id = $1`, [
    input.classGroupId,
  ]);
  if (!klass.rows[0]) throw new TenantAccessError('OFFERING_INVALID', 'class not found');
  const subject = await client.query(`SELECT id, active FROM subjects WHERE id = $1`, [
    input.subjectId,
  ]);
  if (!subject.rows[0]) throw new TenantAccessError('OFFERING_INVALID', 'subject not found');
  if (!subject.rows[0].active) {
    throw new TenantAccessError('OFFERING_INACTIVE_SUBJECT', 'Cannot assign an inactive subject');
  }
  const academicYearId = klass.rows[0].academic_year_id as string;
  const id = newId();
  try {
    await client.query(
      `INSERT INTO class_subject_offerings (id, class_group_id, subject_id, academic_year_id, created_by)
       VALUES ($1,$2,$3,$4,$5)`,
      [id, input.classGroupId, input.subjectId, academicYearId, accountId],
    );
  } catch {
    throw new TenantAccessError('OFFERING_DUPLICATE', 'Subject already assigned to this class');
  }
  const all = await listClassSubjectOfferings(client, { classGroupId: input.classGroupId });
  const created = all.find((o) => o.id === id);
  if (!created) throw new TenantAccessError('OFFERING_INVALID', 'create failed');
  return created;
}

export async function deleteClassSubjectOffering(
  client: PoolClient,
  offeringId: string,
): Promise<void> {
  const result = await client.query(`DELETE FROM class_subject_offerings WHERE id = $1`, [
    offeringId,
  ]);
  if ((result.rowCount ?? 0) === 0) {
    throw new TenantAccessError('OFFERING_NOT_FOUND', 'Not found');
  }
}
