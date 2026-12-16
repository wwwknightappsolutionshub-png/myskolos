import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { accountHasRole } from './school-setup.js';

export type ClassAssignmentRow = {
  studentId: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  gradeName: string | null;
  className: string | null;
  assigned: boolean;
};

async function teacherClassIds(client: PoolClient, accountId: string): Promise<string[]> {
  const rows = await client.query(
    `SELECT o.class_group_id AS id
     FROM teaching_assignments t
     JOIN class_subject_offerings o ON o.id = t.class_subject_offering_id
     JOIN staff_profiles s ON s.id = t.staff_profile_id
     WHERE s.account_id = $1 AND t.status = 'active'
     UNION
     SELECT f.class_group_id AS id
     FROM form_teacher_assignments f
     JOIN staff_profiles s ON s.id = f.staff_profile_id
     WHERE s.account_id = $1 AND f.status = 'active'`,
    [accountId],
  );
  return rows.rows.map((r) => String(r.id));
}

/** Current class placement. A teacher sees only classes they teach. */
export async function classAssignmentSheet(
  client: PoolClient,
  accountId: string,
): Promise<{ rows: ClassAssignmentRow[] }> {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  const teacher = await accountHasRole(client, accountId, 'teacher');
  if (!admin && !teacher) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin or teacher required');
  }
  const params: unknown[] = [];
  let scope = '';
  if (!admin) {
    const classIds = await teacherClassIds(client, accountId);
    params.push(classIds);
    scope = `WHERE e.class_group_id = ANY($1::uuid[])`;
  }
  const rows = await client.query(
    `SELECT s.id AS student_id, s.admission_number, s.given_name, s.family_name,
            gl.display_name AS grade_name, c.name AS class_name,
            (e.class_group_id IS NOT NULL) AS assigned
     FROM student_profiles s
     LEFT JOIN LATERAL (
       SELECT se.class_group_id
       FROM student_enrolments se
       WHERE se.student_id = s.id AND se.status = 'enrolled'
       ORDER BY se.started_on DESC
       LIMIT 1
     ) e ON true
     LEFT JOIN class_groups c ON c.id = e.class_group_id
     LEFT JOIN grade_levels gl ON gl.id = c.grade_level_id
     ${scope}
     ORDER BY s.family_name, s.given_name
     LIMIT 500`,
    params,
  );
  return {
    rows: rows.rows.map((r) => ({
      studentId: String(r.student_id),
      admissionNumber: String(r.admission_number),
      givenName: String(r.given_name),
      familyName: String(r.family_name),
      gradeName: r.grade_name ? String(r.grade_name) : null,
      className: r.class_name ? String(r.class_name) : null,
      assigned: Boolean(r.assigned),
    })),
  };
}
