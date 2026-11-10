import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';
import { assertAssignableStaff, staffProfileForAccount } from './staff.js';

export const ASSIGNMENT_STATUSES = ['active', 'ended'] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];

export interface FormTeacherAssignment {
  id: string;
  staffProfileId: string;
  staffNumber: string;
  staffName: string;
  classGroupId: string;
  className: string;
  academicYearId: string;
  academicYearName: string;
  startsOn: string;
  endsOn: string | null;
  status: AssignmentStatus;
}

export interface TeachingAssignment {
  id: string;
  staffProfileId: string;
  staffNumber: string;
  staffName: string;
  classSubjectOfferingId: string;
  classGroupId: string;
  className: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  academicYearId: string;
  academicYearName: string;
  startsOn: string;
  endsOn: string | null;
  status: AssignmentStatus;
}

function isoDate(d: Date | string): string {
  if (typeof d === 'string') return d.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function requireDate(value: string, code = 'ASSIGNMENT_DATE_INVALID'): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new TenantAccessError(code, 'date must be YYYY-MM-DD');
  }
  return value;
}

function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string }).code === '23505';
}

async function writeAudit(
  client: PoolClient,
  actorId: string,
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
): Promise<void> {
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [newId(), actorId, action, entityType, entityId, summary],
  );
}

function mapForm(r: Record<string, unknown>): FormTeacherAssignment {
  return {
    id: String(r.id),
    staffProfileId: String(r.staff_profile_id),
    staffNumber: String(r.staff_number),
    staffName: `${String(r.given_name)} ${String(r.family_name)}`.trim(),
    classGroupId: String(r.class_group_id),
    className: String(r.class_name),
    academicYearId: String(r.academic_year_id),
    academicYearName: String(r.year_name),
    startsOn: isoDate(r.starts_on as Date | string),
    endsOn: r.ends_on ? isoDate(r.ends_on as Date | string) : null,
    status: r.status as AssignmentStatus,
  };
}

function mapTeaching(r: Record<string, unknown>): TeachingAssignment {
  return {
    id: String(r.id),
    staffProfileId: String(r.staff_profile_id),
    staffNumber: String(r.staff_number),
    staffName: `${String(r.given_name)} ${String(r.family_name)}`.trim(),
    classSubjectOfferingId: String(r.class_subject_offering_id),
    classGroupId: String(r.class_group_id),
    className: String(r.class_name),
    subjectId: String(r.subject_id),
    subjectCode: String(r.subject_code),
    subjectName: String(r.subject_name),
    academicYearId: String(r.academic_year_id),
    academicYearName: String(r.year_name),
    startsOn: isoDate(r.starts_on as Date | string),
    endsOn: r.ends_on ? isoDate(r.ends_on as Date | string) : null,
    status: r.status as AssignmentStatus,
  };
}

const FORM_SELECT = `SELECT a.id, a.staff_profile_id, a.class_group_id, a.academic_year_id,
        a.starts_on, a.ends_on, a.status,
        s.staff_number, s.given_name, s.family_name,
        c.name AS class_name, y.name AS year_name
     FROM form_teacher_assignments a
     JOIN staff_profiles s ON s.id = a.staff_profile_id
     JOIN class_groups c ON c.id = a.class_group_id
     LEFT JOIN grade_levels g ON g.id = c.grade_level_id
     JOIN academic_years y ON y.id = a.academic_year_id`;

const TEACHING_SELECT = `SELECT a.id, a.staff_profile_id, a.class_subject_offering_id, a.academic_year_id,
        a.starts_on, a.ends_on, a.status,
        s.staff_number, s.given_name, s.family_name,
        o.class_group_id, o.subject_id,
        c.name AS class_name, y.name AS year_name,
        sub.code AS subject_code, sub.name AS subject_name
     FROM teaching_assignments a
     JOIN staff_profiles s ON s.id = a.staff_profile_id
     JOIN class_subject_offerings o ON o.id = a.class_subject_offering_id
     JOIN class_groups c ON c.id = o.class_group_id
     LEFT JOIN grade_levels g ON g.id = c.grade_level_id
     JOIN subjects sub ON sub.id = o.subject_id
     JOIN academic_years y ON y.id = a.academic_year_id`;

export async function listFormTeacherAssignments(
  client: PoolClient,
): Promise<FormTeacherAssignment[]> {
  const result = await client.query(
    `${FORM_SELECT} ORDER BY COALESCE(g.sequence_no, 2147483647) ASC, c.name ASC, a.starts_on DESC`,
  );
  return result.rows.map((r) => mapForm(r as Record<string, unknown>));
}

export async function listFormTeacherAssignmentsForStaff(
  client: PoolClient,
  staffId: string,
): Promise<FormTeacherAssignment[]> {
  const result = await client.query(
    `${FORM_SELECT} WHERE a.staff_profile_id = $1 ORDER BY COALESCE(g.sequence_no, 2147483647) ASC, c.name ASC, a.starts_on DESC`,
    [staffId],
  );
  return result.rows.map((r) => mapForm(r as Record<string, unknown>));
}

export async function getFormTeacherAssignment(
  client: PoolClient,
  id: string,
): Promise<FormTeacherAssignment | null> {
  const result = await client.query(`${FORM_SELECT} WHERE a.id = $1`, [id]);
  return result.rows[0] ? mapForm(result.rows[0] as Record<string, unknown>) : null;
}

export async function listTeachingAssignments(client: PoolClient): Promise<TeachingAssignment[]> {
  const result = await client.query(
    `${TEACHING_SELECT} ORDER BY COALESCE(g.sequence_no, 2147483647) ASC, c.name ASC, sub.code ASC`,
  );
  return result.rows.map((r) => mapTeaching(r as Record<string, unknown>));
}

export async function listTeachingAssignmentsForStaff(
  client: PoolClient,
  staffId: string,
): Promise<TeachingAssignment[]> {
  const result = await client.query(
    `${TEACHING_SELECT} WHERE a.staff_profile_id = $1 ORDER BY COALESCE(g.sequence_no, 2147483647) ASC, c.name ASC, sub.code ASC`,
    [staffId],
  );
  return result.rows.map((r) => mapTeaching(r as Record<string, unknown>));
}

export async function getTeachingAssignment(
  client: PoolClient,
  id: string,
): Promise<TeachingAssignment | null> {
  const result = await client.query(`${TEACHING_SELECT} WHERE a.id = $1`, [id]);
  return result.rows[0] ? mapTeaching(result.rows[0] as Record<string, unknown>) : null;
}

async function loadClassYear(
  client: PoolClient,
  classGroupId: string,
): Promise<{ id: string; name: string; academicYearId: string; startsOn: string; endsOn: string }> {
  const klass = await client.query(
    `SELECT c.id, c.name, c.academic_year_id, y.starts_on, y.ends_on, y.name AS year_name
     FROM class_groups c
     JOIN academic_years y ON y.id = c.academic_year_id
     WHERE c.id = $1`,
    [classGroupId],
  );
  if (!klass.rows[0]) throw new TenantAccessError('CLASS_NOT_FOUND', 'class not found');
  const row = klass.rows[0];
  return {
    id: String(row.id),
    name: String(row.name),
    academicYearId: String(row.academic_year_id),
    startsOn: isoDate(row.starts_on),
    endsOn: isoDate(row.ends_on),
  };
}

function assertWithinYear(
  startsOn: string,
  endsOn: string | null,
  yearStarts: string,
  yearEnds: string,
) {
  if (startsOn < yearStarts || startsOn > yearEnds) {
    throw new TenantAccessError(
      'ASSIGNMENT_DATE_INVALID',
      'start date is outside the academic year',
    );
  }
  if (endsOn && (endsOn < yearStarts || endsOn > yearEnds)) {
    throw new TenantAccessError('ASSIGNMENT_DATE_INVALID', 'end date is outside the academic year');
  }
}

export async function createFormTeacherAssignment(
  client: PoolClient,
  actorId: string,
  input: {
    staffProfileId: string;
    classGroupId: string;
    startsOn: string;
    endsOn?: string | null | undefined;
  },
): Promise<FormTeacherAssignment> {
  const staff = await assertAssignableStaff(client, input.staffProfileId);
  const klass = await loadClassYear(client, input.classGroupId);
  const startsOn = requireDate(input.startsOn);
  const endsOn = input.endsOn ? requireDate(input.endsOn) : null;
  if (endsOn && endsOn < startsOn) {
    throw new TenantAccessError('ASSIGNMENT_DATE_INVALID', 'end date cannot precede start date');
  }
  assertWithinYear(startsOn, endsOn, klass.startsOn, klass.endsOn);
  const id = newId();
  try {
    await client.query(
      `INSERT INTO form_teacher_assignments (
         id, staff_profile_id, class_group_id, academic_year_id, starts_on, ends_on, status, created_by
       ) VALUES ($1,$2,$3,$4,$5::date,$6::date,'active',$7)`,
      [id, staff.id, klass.id, klass.academicYearId, startsOn, endsOn, actorId],
    );
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new TenantAccessError(
        'FORM_TEACHER_CONFLICT',
        'an active form teacher already exists for this class',
      );
    }
    throw err;
  }
  await writeAudit(
    client,
    actorId,
    'form_teacher.created',
    'form_teacher_assignments',
    id,
    `Assigned staff ${staff.staffNumber} as form teacher`,
  );
  const created = await getFormTeacherAssignment(client, id);
  if (!created) throw new TenantAccessError('ASSIGNMENT_INVALID', 'create failed');
  return created;
}

export async function updateFormTeacherAssignment(
  client: PoolClient,
  actorId: string,
  assignmentId: string,
  patch: { endsOn?: string | null | undefined; status?: AssignmentStatus | undefined },
): Promise<FormTeacherAssignment> {
  const existing = await getFormTeacherAssignment(client, assignmentId);
  if (!existing) throw new TenantAccessError('ASSIGNMENT_NOT_FOUND', 'assignment not found');
  if (existing.status === 'ended' && patch.status && patch.status !== 'ended') {
    throw new TenantAccessError('ASSIGNMENT_ENDED', 'ended assignments cannot be reactivated');
  }
  const klass = await loadClassYear(client, existing.classGroupId);
  let endsOn =
    patch.endsOn === undefined ? existing.endsOn : patch.endsOn ? requireDate(patch.endsOn) : null;
  const nextStatus = patch.status ?? existing.status;
  if (nextStatus === 'ended') {
    endsOn = endsOn ?? isoDate(new Date());
    if (endsOn < existing.startsOn) {
      throw new TenantAccessError('ASSIGNMENT_DATE_INVALID', 'end date cannot precede start date');
    }
  }
  if (endsOn && endsOn < existing.startsOn) {
    throw new TenantAccessError('ASSIGNMENT_DATE_INVALID', 'end date cannot precede start date');
  }
  assertWithinYear(existing.startsOn, endsOn, klass.startsOn, klass.endsOn);
  await client.query(
    `UPDATE form_teacher_assignments
     SET ends_on = $2::date, status = $3, updated_at = now(),
         ended_by = CASE WHEN $3 = 'ended' THEN $4 ELSE ended_by END,
         ended_at = CASE WHEN $3 = 'ended' THEN now() ELSE ended_at END
     WHERE id = $1`,
    [assignmentId, endsOn, nextStatus, actorId],
  );
  if (nextStatus === 'ended' && existing.status !== 'ended') {
    await writeAudit(
      client,
      actorId,
      'form_teacher.ended',
      'form_teacher_assignments',
      assignmentId,
      'Ended form-teacher assignment',
    );
  } else {
    await writeAudit(
      client,
      actorId,
      'form_teacher.updated',
      'form_teacher_assignments',
      assignmentId,
      'Updated form-teacher assignment dates',
    );
  }
  const updated = await getFormTeacherAssignment(client, assignmentId);
  if (!updated) throw new TenantAccessError('ASSIGNMENT_NOT_FOUND', 'assignment not found');
  return updated;
}

export async function createTeachingAssignment(
  client: PoolClient,
  actorId: string,
  input: {
    staffProfileId: string;
    classSubjectOfferingId: string;
    startsOn: string;
    endsOn?: string | null | undefined;
  },
): Promise<TeachingAssignment> {
  const staff = await assertAssignableStaff(client, input.staffProfileId);
  const offering = await client.query(
    `SELECT o.id, o.class_group_id, o.subject_id, o.academic_year_id, y.starts_on, y.ends_on, sub.active
     FROM class_subject_offerings o
     JOIN academic_years y ON y.id = o.academic_year_id
     JOIN subjects sub ON sub.id = o.subject_id
     WHERE o.id = $1`,
    [input.classSubjectOfferingId],
  );
  if (!offering.rows[0]) throw new TenantAccessError('OFFERING_NOT_FOUND', 'offering not found');
  const row = offering.rows[0];
  if (row.active === false) {
    throw new TenantAccessError('SUBJECT_INACTIVE', 'subject is inactive');
  }
  const klass = await loadClassYear(client, String(row.class_group_id));
  if (klass.academicYearId !== String(row.academic_year_id)) {
    throw new TenantAccessError('OFFERING_YEAR_MISMATCH', 'offering year does not match class');
  }
  const startsOn = requireDate(input.startsOn);
  const endsOn = input.endsOn ? requireDate(input.endsOn) : null;
  if (endsOn && endsOn < startsOn) {
    throw new TenantAccessError('ASSIGNMENT_DATE_INVALID', 'end date cannot precede start date');
  }
  assertWithinYear(startsOn, endsOn, klass.startsOn, klass.endsOn);
  const id = newId();
  try {
    await client.query(
      `INSERT INTO teaching_assignments (
         id, staff_profile_id, class_subject_offering_id, academic_year_id, starts_on, ends_on, status, created_by
       ) VALUES ($1,$2,$3,$4,$5::date,$6::date,'active',$7)`,
      [id, staff.id, String(row.id), klass.academicYearId, startsOn, endsOn, actorId],
    );
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new TenantAccessError(
        'TEACHING_CONFLICT',
        'an active teaching assignment already exists for this offering',
      );
    }
    throw err;
  }
  await writeAudit(
    client,
    actorId,
    'teaching.created',
    'teaching_assignments',
    id,
    `Assigned staff ${staff.staffNumber} to class-subject offering`,
  );
  const created = await getTeachingAssignment(client, id);
  if (!created) throw new TenantAccessError('ASSIGNMENT_INVALID', 'create failed');
  return created;
}

export async function updateTeachingAssignment(
  client: PoolClient,
  actorId: string,
  assignmentId: string,
  patch: { endsOn?: string | null | undefined; status?: AssignmentStatus | undefined },
): Promise<TeachingAssignment> {
  const existing = await getTeachingAssignment(client, assignmentId);
  if (!existing) throw new TenantAccessError('ASSIGNMENT_NOT_FOUND', 'assignment not found');
  if (existing.status === 'ended' && patch.status && patch.status !== 'ended') {
    throw new TenantAccessError('ASSIGNMENT_ENDED', 'ended assignments cannot be reactivated');
  }
  const klass = await loadClassYear(client, existing.classGroupId);
  let endsOn =
    patch.endsOn === undefined ? existing.endsOn : patch.endsOn ? requireDate(patch.endsOn) : null;
  const nextStatus = patch.status ?? existing.status;
  if (nextStatus === 'ended') {
    endsOn = endsOn ?? isoDate(new Date());
  }
  if (endsOn && endsOn < existing.startsOn) {
    throw new TenantAccessError('ASSIGNMENT_DATE_INVALID', 'end date cannot precede start date');
  }
  assertWithinYear(existing.startsOn, endsOn, klass.startsOn, klass.endsOn);
  await client.query(
    `UPDATE teaching_assignments
     SET ends_on = $2::date, status = $3, updated_at = now(),
         ended_by = CASE WHEN $3 = 'ended' THEN $4 ELSE ended_by END,
         ended_at = CASE WHEN $3 = 'ended' THEN now() ELSE ended_at END
     WHERE id = $1`,
    [assignmentId, endsOn, nextStatus, actorId],
  );
  await writeAudit(
    client,
    actorId,
    nextStatus === 'ended' ? 'teaching.ended' : 'teaching.updated',
    'teaching_assignments',
    assignmentId,
    nextStatus === 'ended' ? 'Ended teaching assignment' : 'Updated teaching assignment dates',
  );
  const updated = await getTeachingAssignment(client, assignmentId);
  if (!updated) throw new TenantAccessError('ASSIGNMENT_NOT_FOUND', 'assignment not found');
  return updated;
}

export async function listActiveFormTeacherClassIds(
  client: PoolClient,
  accountId: string,
): Promise<string[]> {
  const staff = await staffProfileForAccount(client, accountId);
  if (!staff || staff.employmentStatus !== 'active' || staff.accountStatus !== 'active') {
    return [];
  }
  const result = await client.query<{ class_group_id: string }>(
    `SELECT class_group_id FROM form_teacher_assignments
     WHERE staff_profile_id = $1 AND status = 'active'`,
    [staff.id],
  );
  return result.rows.map((r) => String(r.class_group_id));
}

export async function assertCanManageClassRegister(
  client: PoolClient,
  accountId: string,
  classGroupId: string,
  dateRaw: string,
): Promise<void> {
  if (await accountHasRole(client, accountId, 'school_admin')) return;
  if (!(await accountHasRole(client, accountId, 'teacher'))) {
    throw new TenantAccessError(
      'REGISTER_SCOPE_REQUIRED',
      'Daily registers require school_admin or an active form-teacher assignment',
    );
  }
  const date = requireDate(dateRaw, 'ATTENDANCE_DATE_INVALID');
  const staff = await staffProfileForAccount(client, accountId);
  if (!staff || staff.employmentStatus !== 'active' || staff.accountStatus !== 'active') {
    throw new TenantAccessError(
      'REGISTER_SCOPE_REQUIRED',
      'No active form-teacher assignment for this class',
    );
  }
  const hit = await client.query(
    `SELECT 1 FROM form_teacher_assignments
     WHERE staff_profile_id = $1
       AND class_group_id = $2
       AND status = 'active'
       AND starts_on <= $3::date
       AND (ends_on IS NULL OR ends_on >= $3::date)`,
    [staff.id, classGroupId, date],
  );
  if (!hit.rows[0]) {
    throw new TenantAccessError(
      'REGISTER_SCOPE_REQUIRED',
      'No active form-teacher assignment for this class',
    );
  }
}

export async function assertCanReadStudentAttendanceHistory(
  client: PoolClient,
  accountId: string,
  studentId: string,
): Promise<{ filterClassIds: string[] | null }> {
  if (await accountHasRole(client, accountId, 'school_admin')) {
    return { filterClassIds: null };
  }
  const classIds = await listActiveFormTeacherClassIds(client, accountId);
  if (classIds.length === 0) {
    throw new TenantAccessError(
      'REGISTER_SCOPE_REQUIRED',
      'No active form-teacher assignment for this class',
    );
  }
  const enrolled = await client.query(
    `SELECT 1 FROM student_enrolments
     WHERE student_id = $1 AND class_group_id = ANY($2::uuid[])`,
    [studentId, classIds],
  );
  if (!enrolled.rows[0]) {
    throw new TenantAccessError(
      'REGISTER_SCOPE_REQUIRED',
      'No active form-teacher assignment for this class',
    );
  }
  return { filterClassIds: classIds };
}

export async function listActiveTeachingOfferingIds(
  client: PoolClient,
  accountId: string,
): Promise<string[]> {
  const staff = await staffProfileForAccount(client, accountId);
  if (!staff || staff.employmentStatus !== 'active' || staff.accountStatus !== 'active') {
    return [];
  }
  const result = await client.query<{ class_subject_offering_id: string }>(
    `SELECT class_subject_offering_id FROM teaching_assignments
     WHERE staff_profile_id = $1 AND status = 'active'`,
    [staff.id],
  );
  return result.rows.map((r) => String(r.class_subject_offering_id));
}

export async function assertCanManageOfferingAssessments(
  client: PoolClient,
  accountId: string,
  offeringId: string,
  asOfDate: string,
): Promise<void> {
  if (await accountHasRole(client, accountId, 'school_admin')) return;
  if (!(await accountHasRole(client, accountId, 'teacher'))) {
    throw new TenantAccessError(
      'ASSESSMENT_SCOPE_REQUIRED',
      'Assessments require school_admin or an active subject teaching assignment',
    );
  }
  const date = requireDate(asOfDate, 'ASSESSMENT_DATE_INVALID');
  const staff = await staffProfileForAccount(client, accountId);
  if (!staff || staff.employmentStatus !== 'active' || staff.accountStatus !== 'active') {
    throw new TenantAccessError(
      'ASSESSMENT_SCOPE_REQUIRED',
      'No active teaching assignment for this class-subject offering',
    );
  }
  const hit = await client.query(
    `SELECT 1 FROM teaching_assignments
     WHERE staff_profile_id = $1
       AND class_subject_offering_id = $2
       AND status = 'active'
       AND starts_on <= $3::date
       AND (ends_on IS NULL OR ends_on >= $3::date)`,
    [staff.id, offeringId, date],
  );
  if (!hit.rows[0]) {
    throw new TenantAccessError(
      'ASSESSMENT_SCOPE_REQUIRED',
      'No active teaching assignment for this class-subject offering',
    );
  }
}
