import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { accountHasRole } from './school-setup.js';

export type LearningStaffContext = { isAdmin: boolean; isTeacher: boolean };

export async function requireLearningStaff(
  client: PoolClient,
  accountId: string,
): Promise<LearningStaffContext> {
  const isAdmin = await accountHasRole(client, accountId, 'school_admin');
  const isTeacher = await accountHasRole(client, accountId, 'teacher');
  if (!isAdmin && !isTeacher) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin or teacher required');
  }
  return { isAdmin, isTeacher };
}

export async function requireLearningAdmin(client: PoolClient, accountId: string): Promise<void> {
  if (!(await accountHasRole(client, accountId, 'school_admin'))) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
  }
}

export async function listLearningClassSubjectOptions(client: PoolClient): Promise<{
  classes: Array<{ id: string; name: string; academicYearId: string }>;
  subjects: Array<{ id: string; code: string; name: string }>;
  years: Array<{ id: string; name: string }>;
}> {
  const [classes, subjects, years] = await Promise.all([
    client.query<{ id: string; name: string; academic_year_id: string }>(
      `SELECT c.id, c.name, c.academic_year_id
       FROM class_groups c
       LEFT JOIN grade_levels g ON g.id = c.grade_level_id
       ORDER BY COALESCE(g.sequence_no, 2147483647) ASC, c.name ASC`,
    ),
    client.query<{ id: string; code: string; name: string }>(
      `SELECT id, code, name FROM subjects WHERE active = true ORDER BY code ASC`,
    ),
    client.query<{ id: string; name: string }>(
      `SELECT id, name FROM academic_years ORDER BY starts_on DESC NULLS LAST, name ASC`,
    ),
  ]);
  return {
    classes: classes.rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      academicYearId: String(r.academic_year_id),
    })),
    subjects: subjects.rows.map((r) => ({
      id: String(r.id),
      code: String(r.code),
      name: String(r.name),
    })),
    years: years.rows.map((r) => ({ id: String(r.id), name: String(r.name) })),
  };
}

export async function assertClassSubject(
  client: PoolClient,
  classGroupId: string,
  subjectId: string,
): Promise<void> {
  const cls = await client.query(`SELECT id FROM class_groups WHERE id = $1`, [classGroupId]);
  if (!cls.rows[0]) throw new TenantAccessError('CLASS_INVALID', 'Unknown class');
  const sub = await client.query(`SELECT id FROM subjects WHERE id = $1 AND active = true`, [
    subjectId,
  ]);
  if (!sub.rows[0]) throw new TenantAccessError('SUBJECT_INVALID', 'Unknown subject');
}

export function iso(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}
