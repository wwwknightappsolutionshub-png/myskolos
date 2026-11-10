import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import {
  getStudent,
  listEnrolments,
  listGuardianLinks,
  type StudentEnrolment,
  type StudentProfile,
  type StudentStatus,
} from './admissions.js';
import { accountHasRole, listAccountRoles } from './school-setup.js';
import { createInAppNotification } from './messaging.js';
import { listStaffProfiles } from './staff.js';
import { listStudentFeeAccounts, suggestFeePaymentRiskFromAccounts } from './fees.js';
import {
  getSchoolControlSettings,
  listBehaviourPointCategories,
  resolveBehaviourPointsForRecord,
} from './school-control.js';
import { staffMayViewStudentBehaviour } from './behaviour.js';

const GRADUATE_GRADE_CODES = new Set(['jss3', 'sss3']);

export type LifecycleActor =
  | { allowed: true; via: 'school_admin' | 'bursar' | 'accounts' | 'form_teacher' }
  | { allowed: false };

export type PromoteOptionClass = {
  id: string;
  name: string;
  gradeCode: string;
  gradeName: string;
  sequenceNo: number;
  stepAbove: 1 | 2;
  formTeacher: {
    staffProfileId: string;
    displayName: string;
    accountId: string | null;
  } | null;
};

export type TeacherOption = {
  staffProfileId: string;
  displayName: string;
  accountId: string | null;
};

function isoDate(v: Date | string): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

function requireDate(raw: string, field: string): string {
  const d = String(raw ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) {
    throw new TenantAccessError('LIFECYCLE_DATE_INVALID', `${field} must be YYYY-MM-DD`);
  }
  return d;
}

async function currentEnrolment(
  client: PoolClient,
  studentId: string,
): Promise<(StudentEnrolment & { className: string; gradeCode: string; gradeName: string; sequenceNo: number; yearName: string }) | null> {
  const row = await client.query(
    `SELECT e.*, c.name AS class_name, g.code AS grade_code, g.display_name AS grade_name,
            g.sequence_no, y.name AS year_name
     FROM student_enrolments e
     JOIN class_groups c ON c.id = e.class_group_id
     JOIN grade_levels g ON g.id = c.grade_level_id
     JOIN academic_years y ON y.id = e.academic_year_id
     WHERE e.student_id = $1 AND e.status = 'enrolled'
     ORDER BY e.started_on DESC
     LIMIT 1`,
    [studentId],
  );
  if (!row.rows[0]) return null;
  const r = row.rows[0] as Record<string, unknown>;
  return {
    id: String(r.id),
    studentId: String(r.student_id),
    academicYearId: String(r.academic_year_id),
    classGroupId: String(r.class_group_id),
    classArmId: r.class_arm_id == null ? null : String(r.class_arm_id),
    status: String(r.status),
    startedOn: isoDate(r.started_on as Date | string),
    endedOn: r.ended_on ? isoDate(r.ended_on as Date | string) : null,
    className: String(r.class_name),
    gradeCode: String(r.grade_code),
    gradeName: String(r.grade_name),
    sequenceNo: Number(r.sequence_no),
    yearName: String(r.year_name),
  };
}

async function formTeacherForClass(
  client: PoolClient,
  classGroupId: string,
): Promise<{
  staffProfileId: string;
  displayName: string;
  accountId: string | null;
  assignmentId: string;
  startsOn: string;
} | null> {
  const row = await client.query(
    `SELECT a.id, a.staff_profile_id, a.starts_on, s.given_name, s.family_name, s.account_id
     FROM form_teacher_assignments a
     JOIN staff_profiles s ON s.id = a.staff_profile_id
     WHERE a.class_group_id = $1 AND a.status = 'active'
     LIMIT 1`,
    [classGroupId],
  );
  if (!row.rows[0]) return null;
  const r = row.rows[0] as Record<string, unknown>;
  return {
    assignmentId: String(r.id),
    staffProfileId: String(r.staff_profile_id),
    displayName: `${String(r.given_name)} ${String(r.family_name)}`.trim(),
    accountId: r.account_id ? String(r.account_id) : null,
    startsOn: isoDate(r.starts_on as Date | string),
  };
}

export async function resolveLifecycleActor(
  client: PoolClient,
  accountId: string,
  studentId: string,
): Promise<LifecycleActor> {
  if (await accountHasRole(client, accountId, 'school_admin')) {
    return { allowed: true, via: 'school_admin' };
  }
  if (await accountHasRole(client, accountId, 'bursar')) {
    return { allowed: true, via: 'bursar' };
  }
  if (await accountHasRole(client, accountId, 'accounts')) {
    return { allowed: true, via: 'accounts' };
  }
  const enrolment = await currentEnrolment(client, studentId);
  if (!enrolment) return { allowed: false };
  const staff = await client.query(
    `SELECT s.id FROM staff_profiles s WHERE s.account_id = $1 LIMIT 1`,
    [accountId],
  );
  const staffId = staff.rows[0]?.id ? String(staff.rows[0].id) : null;
  if (!staffId) return { allowed: false };
  const ft = await client.query(
    `SELECT 1 FROM form_teacher_assignments
     WHERE staff_profile_id = $1 AND class_group_id = $2 AND status = 'active'
     LIMIT 1`,
    [staffId, enrolment.classGroupId],
  );
  if (ft.rowCount) return { allowed: true, via: 'form_teacher' };
  return { allowed: false };
}

export async function assertLifecycleActor(
  client: PoolClient,
  accountId: string,
  studentId: string,
): Promise<LifecycleActor & { allowed: true }> {
  const actor = await resolveLifecycleActor(client, accountId, studentId);
  if (!actor.allowed) {
    throw new TenantAccessError(
      'LIFECYCLE_FORBIDDEN',
      'Only school admin, bursar, accounts, or the associated class teacher may perform this action',
    );
  }
  return actor;
}

export function isGraduateEligibleGrade(code: string, displayName?: string): boolean {
  const c = code.trim().toLowerCase().replace(/\s+/g, '');
  if (GRADUATE_GRADE_CODES.has(c)) return true;
  const n = (displayName ?? '').trim().toLowerCase().replace(/\s+/g, '');
  return n === 'jss3' || n === 'sss3';
}

export async function listPromoteOptions(
  client: PoolClient,
  studentId: string,
): Promise<{
  currentClass: {
    id: string;
    name: string;
    gradeCode: string;
    gradeName: string;
    sequenceNo: number;
    yearName: string;
  } | null;
  options: PromoteOptionClass[];
  teachers: TeacherOption[];
}> {
  const enrolment = await currentEnrolment(client, studentId);
  if (!enrolment) {
    const teachersEmpty = await listTeacherOptions(client);
    return { currentClass: null, options: [], teachers: teachersEmpty };
  }
  const classes = await client.query(
    `SELECT c.id, c.name, g.code AS grade_code, g.display_name AS grade_name, g.sequence_no
     FROM class_groups c
     JOIN grade_levels g ON g.id = c.grade_level_id
     WHERE c.academic_year_id = $1
       AND g.sequence_no > $2
       AND g.sequence_no <= $2 + 2
       AND COALESCE(c.status, 'active') = 'active'
     ORDER BY g.sequence_no ASC, lower(c.name) ASC`,
    [enrolment.academicYearId, enrolment.sequenceNo],
  );
  const options: PromoteOptionClass[] = [];
  for (const row of classes.rows) {
    const r = row as Record<string, unknown>;
    const id = String(r.id);
    const seq = Number(r.sequence_no);
    const step = (seq - enrolment.sequenceNo) as 1 | 2;
    const formTeacher = await formTeacherForClass(client, id);
    options.push({
      id,
      name: String(r.name),
      gradeCode: String(r.grade_code),
      gradeName: String(r.grade_name),
      sequenceNo: seq,
      stepAbove: step,
      formTeacher: formTeacher
        ? {
            staffProfileId: formTeacher.staffProfileId,
            displayName: formTeacher.displayName,
            accountId: formTeacher.accountId,
          }
        : null,
    });
  }
  const teachers = await listTeacherOptions(client);
  return {
    currentClass: {
      id: enrolment.classGroupId,
      name: enrolment.className,
      gradeCode: enrolment.gradeCode,
      gradeName: enrolment.gradeName,
      sequenceNo: enrolment.sequenceNo,
      yearName: enrolment.yearName,
    },
    options,
    teachers,
  };
}

async function listTeacherOptions(client: PoolClient): Promise<TeacherOption[]> {
  const staff = await listStaffProfiles(client);
  return staff
    .filter((s) => s.employmentStatus === 'active')
    .map((s) => ({
      staffProfileId: s.id,
      displayName: `${s.givenName} ${s.familyName}`.trim(),
      accountId: s.accountId,
    }));
}

async function writeLifecycleEvent(
  client: PoolClient,
  input: {
    studentId: string;
    accountId: string;
    eventType: 'withdraw' | 'graduate' | 'promote' | 'transfer_class' | 'transfer_out';
    eventOn: string;
    notes?: string | null;
    fromClassGroupId?: string | null;
    toClassGroupId?: string | null;
    fromStaffProfileId?: string | null;
    toStaffProfileId?: string | null;
    payload?: Record<string, unknown>;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO student_lifecycle_events
       (id, student_id, event_type, event_on, notes, from_class_group_id, to_class_group_id,
        from_staff_profile_id, to_staff_profile_id, payload, created_by)
     VALUES ($1,$2,$3,$4::date,$5,$6,$7,$8,$9,$10::jsonb,$11)`,
    [
      newId(),
      input.studentId,
      input.eventType,
      input.eventOn,
      input.notes?.trim() || null,
      input.fromClassGroupId ?? null,
      input.toClassGroupId ?? null,
      input.fromStaffProfileId ?? null,
      input.toStaffProfileId ?? null,
      JSON.stringify(input.payload ?? {}),
      input.accountId,
    ],
  );
}

export async function withdrawStudent(
  client: PoolClient,
  accountId: string,
  studentId: string,
  input: { withdrawalOn: string; reason: string },
): Promise<{ student: StudentProfile }> {
  await assertLifecycleActor(client, accountId, studentId);
  const student = await getStudent(client, studentId);
  if (student.status !== 'active') {
    throw new TenantAccessError('LIFECYCLE_STATE', 'Only active students can be withdrawn');
  }
  const withdrawalOn = requireDate(input.withdrawalOn, 'Withdrawal Date');
  const reason = String(input.reason ?? '').trim();
  if (!reason) {
    throw new TenantAccessError('LIFECYCLE_REASON_REQUIRED', 'Reason for withdrawal is required');
  }
  const enrolment = await currentEnrolment(client, studentId);
  if (enrolment) {
    await client.query(
      `UPDATE student_enrolments
       SET status = 'withdrawn', ended_on = $2::date
       WHERE id = $1`,
      [enrolment.id, withdrawalOn],
    );
  }
  await client.query(
    `UPDATE student_profiles
     SET status = 'withdrawn', withdrawal_on = $2::date, withdrawal_reason = $3, updated_at = now()
     WHERE id = $1`,
    [studentId, withdrawalOn, reason.slice(0, 2000)],
  );
  await writeLifecycleEvent(client, {
    studentId,
    accountId,
    eventType: 'withdraw',
    eventOn: withdrawalOn,
    notes: reason,
    fromClassGroupId: enrolment?.classGroupId ?? null,
  });
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,'student.withdraw','student',$3,$4)`,
    [newId(), accountId, studentId, `Withdrew ${student.givenName} ${student.familyName}`],
  );
  return { student: await getStudent(client, studentId) };
}

export async function graduateStudent(
  client: PoolClient,
  accountId: string,
  studentId: string,
  input: { graduatedOn: string; moreDetails?: string | null },
): Promise<{ student: StudentProfile }> {
  await assertLifecycleActor(client, accountId, studentId);
  const student = await getStudent(client, studentId);
  if (student.status !== 'active') {
    throw new TenantAccessError('LIFECYCLE_STATE', 'Only active students can be graduated');
  }
  const enrolment = await currentEnrolment(client, studentId);
  if (!enrolment) {
    throw new TenantAccessError('LIFECYCLE_NO_CLASS', 'Student has no active enrolment');
  }
  if (!isGraduateEligibleGrade(enrolment.gradeCode, enrolment.gradeName)) {
    throw new TenantAccessError(
      'LIFECYCLE_GRADUATE_GRADE',
      'Only students in JSS 3 or SSS 3 can be graduated',
    );
  }
  const graduatedOn = requireDate(input.graduatedOn, 'Graduated on');
  const notes = input.moreDetails?.trim() || null;
  await client.query(
    `UPDATE student_enrolments
     SET status = 'transferred', ended_on = $2::date
     WHERE id = $1`,
    [enrolment.id, graduatedOn],
  );
  await client.query(
    `UPDATE student_profiles
     SET status = 'graduated', graduated_on = $2::date, graduation_notes = $3, updated_at = now()
     WHERE id = $1`,
    [studentId, graduatedOn, notes?.slice(0, 2000) ?? null],
  );
  await writeLifecycleEvent(client, {
    studentId,
    accountId,
    eventType: 'graduate',
    eventOn: graduatedOn,
    notes,
    fromClassGroupId: enrolment.classGroupId,
  });
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,'student.graduate','student',$3,$4)`,
    [newId(), accountId, studentId, `Graduated ${student.givenName} ${student.familyName}`],
  );
  return { student: await getStudent(client, studentId) };
}

export type PromoteResult = {
  student: StudentProfile;
  enrolment: StudentEnrolment;
  notifiedAccountId: string | null;
  notifyEmail: string | null;
  notifyTitle: string;
  notifyBody: string;
  notifyHref: string;
};

export async function promoteStudent(
  client: PoolClient,
  accountId: string,
  studentId: string,
  input: {
    promotedOn: string;
    newClassGroupId: string;
    newClassTeacherStaffId?: string | null;
  },
): Promise<PromoteResult> {
  await assertLifecycleActor(client, accountId, studentId);
  const { assertNoFinanceHold } = await import('./ledger.js');
  await assertNoFinanceHold(client, studentId, 'enrolment');
  const student = await getStudent(client, studentId);
  if (student.status !== 'active') {
    throw new TenantAccessError('LIFECYCLE_STATE', 'Only active students can be promoted');
  }
  const enrolment = await currentEnrolment(client, studentId);
  if (!enrolment) {
    throw new TenantAccessError('LIFECYCLE_NO_CLASS', 'Student has no active enrolment');
  }
  const promotedOn = requireDate(input.promotedOn, 'Date of promotion');
  const newClassGroupId = String(input.newClassGroupId ?? '').trim();
  if (!newClassGroupId) {
    throw new TenantAccessError('LIFECYCLE_CLASS_REQUIRED', 'New Class is required');
  }

  const target = await client.query(
    `SELECT c.id, c.name, c.academic_year_id, g.code AS grade_code, g.display_name AS grade_name,
            g.sequence_no
     FROM class_groups c
     JOIN grade_levels g ON g.id = c.grade_level_id
     WHERE c.id = $1`,
    [newClassGroupId],
  );
  if (!target.rows[0]) {
    throw new TenantAccessError('LIFECYCLE_CLASS_INVALID', 'New class was not found');
  }
  const t = target.rows[0] as Record<string, unknown>;
  if (String(t.academic_year_id) !== enrolment.academicYearId) {
    throw new TenantAccessError(
      'LIFECYCLE_CLASS_YEAR',
      'New class must be in the same academic year',
    );
  }
  const step = Number(t.sequence_no) - enrolment.sequenceNo;
  if (step < 1 || step > 2) {
    throw new TenantAccessError(
      'LIFECYCLE_CLASS_STEP',
      'New class may be at most two grade steps above the current class',
    );
  }

  const previousTeacher = await formTeacherForClass(client, enrolment.classGroupId);
  let newTeacherStaffId = input.newClassTeacherStaffId?.trim() || null;
  const existingNewFt = await formTeacherForClass(client, newClassGroupId);
  if (!newTeacherStaffId && existingNewFt) {
    newTeacherStaffId = existingNewFt.staffProfileId;
  }
  if (!newTeacherStaffId) {
    throw new TenantAccessError(
      'LIFECYCLE_TEACHER_REQUIRED',
      'New Class Teacher is required when the destination class has no form teacher',
    );
  }

  const teacherRow = await client.query(
    `SELECT id, given_name, family_name, account_id FROM staff_profiles WHERE id = $1`,
    [newTeacherStaffId],
  );
  if (!teacherRow.rows[0]) {
    throw new TenantAccessError('LIFECYCLE_TEACHER_INVALID', 'New class teacher was not found');
  }
  const teacher = teacherRow.rows[0] as Record<string, unknown>;
  const teacherDisplay = `${String(teacher.given_name)} ${String(teacher.family_name)}`.trim();
  const teacherAccountId = teacher.account_id ? String(teacher.account_id) : null;

  if (previousTeacher) {
    await client.query(
      `INSERT INTO student_previous_teachers
         (id, student_id, staff_profile_id, staff_display_name, class_group_id, class_name,
          academic_year_id, academic_year_name, started_on, ended_on, reason, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::date,$10::date,'promote',$11)`,
      [
        newId(),
        studentId,
        previousTeacher.staffProfileId,
        previousTeacher.displayName,
        enrolment.classGroupId,
        enrolment.className,
        enrolment.academicYearId,
        enrolment.yearName,
        previousTeacher.startsOn,
        promotedOn,
        accountId,
      ],
    );
  }

  await client.query(
    `UPDATE student_enrolments
     SET status = 'transferred', ended_on = $2::date
     WHERE id = $1`,
    [enrolment.id, promotedOn],
  );

  const newEnrolmentId = newId();
  await client.query(
    `INSERT INTO student_enrolments
       (id, student_id, academic_year_id, class_group_id, class_arm_id, status, started_on, created_by)
     VALUES ($1,$2,$3,$4,NULL,'enrolled',$5::date,$6)`,
    [
      newEnrolmentId,
      studentId,
      enrolment.academicYearId,
      newClassGroupId,
      promotedOn,
      accountId,
    ],
  );

  if (!existingNewFt || existingNewFt.staffProfileId !== newTeacherStaffId) {
    if (existingNewFt) {
      await client.query(
        `UPDATE form_teacher_assignments
         SET status = 'ended', ends_on = $2::date
         WHERE id = $1`,
        [existingNewFt.assignmentId, promotedOn],
      );
    }
    await client.query(
      `INSERT INTO form_teacher_assignments
         (id, staff_profile_id, class_group_id, academic_year_id, starts_on, status, created_by)
       VALUES ($1,$2,$3,$4,$5::date,'active',$6)`,
      [
        newId(),
        newTeacherStaffId,
        newClassGroupId,
        enrolment.academicYearId,
        promotedOn,
        accountId,
      ],
    );
  }

  await writeLifecycleEvent(client, {
    studentId,
    accountId,
    eventType: 'promote',
    eventOn: promotedOn,
    fromClassGroupId: enrolment.classGroupId,
    toClassGroupId: newClassGroupId,
    fromStaffProfileId: previousTeacher?.staffProfileId ?? null,
    toStaffProfileId: newTeacherStaffId,
    payload: {
      fromClassName: enrolment.className,
      toClassName: String(t.name),
      step,
    },
  });

  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,'student.promote','student',$3,$4)`,
    [
      newId(),
      accountId,
      studentId,
      `Promoted ${student.givenName} ${student.familyName} to ${String(t.name)}`,
    ],
  );

  const notifyTitle = 'New student assigned to your class';
  const notifyBody = `${student.givenName} ${student.familyName} (${student.admissionNumber}) was promoted into ${String(t.name)}. Open the student profile to review bio and enrolment.`;
  const notifyHref = `/app/students/${studentId}`;
  let notifyEmail: string | null = null;

  if (teacherAccountId) {
    await createInAppNotification(client, {
      accountId: teacherAccountId,
      kind: 'system',
      title: notifyTitle,
      body: notifyBody,
      href: notifyHref,
      sourceType: 'student_promote',
      sourceId: studentId,
    });
    const emailRow = await client.query(
      `SELECT email_normalized FROM school_accounts WHERE id = $1`,
      [teacherAccountId],
    );
    notifyEmail = emailRow.rows[0]?.email_normalized
      ? String(emailRow.rows[0].email_normalized)
      : null;
  }

  const updated = await getStudent(client, studentId);
  return {
    student: updated,
    enrolment: {
      id: newEnrolmentId,
      studentId,
      academicYearId: enrolment.academicYearId,
      classGroupId: newClassGroupId,
      classArmId: null,
      status: 'enrolled',
      startedOn: promotedOn,
      endedOn: null,
    },
    notifiedAccountId: teacherAccountId,
    notifyEmail,
    notifyTitle,
    notifyBody,
    notifyHref,
  };
}

export async function listClassTransferOptions(
  client: PoolClient,
  studentId: string,
): Promise<{
  currentClass: { id: string; name: string; yearName: string } | null;
  options: Array<{ id: string; name: string; gradeName: string }>;
}> {
  const enrolment = await currentEnrolment(client, studentId);
  if (!enrolment) return { currentClass: null, options: [] };
  const classes = await client.query(
    `SELECT c.id, c.name, g.display_name AS grade_name
     FROM class_groups c
     JOIN grade_levels g ON g.id = c.grade_level_id
     WHERE c.academic_year_id = $1
       AND c.id <> $2
       AND COALESCE(c.status, 'active') = 'active'
     ORDER BY g.sequence_no ASC, lower(c.name) ASC`,
    [enrolment.academicYearId, enrolment.classGroupId],
  );
  return {
    currentClass: {
      id: enrolment.classGroupId,
      name: enrolment.className,
      yearName: enrolment.yearName,
    },
    options: classes.rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      gradeName: String(r.grade_name),
    })),
  };
}

export async function transferStudentClass(
  client: PoolClient,
  accountId: string,
  studentId: string,
  input: { transferredOn: string; newClassGroupId: string },
): Promise<{ student: StudentProfile }> {
  await assertLifecycleActor(client, accountId, studentId);
  const student = await getStudent(client, studentId);
  if (student.status !== 'active') {
    throw new TenantAccessError('LIFECYCLE_STATE', 'Only active students can be transferred between classes');
  }
  const enrolment = await currentEnrolment(client, studentId);
  if (!enrolment) {
    throw new TenantAccessError('LIFECYCLE_NO_CLASS', 'Student has no active enrolment');
  }
  const transferredOn = requireDate(input.transferredOn, 'Transfer date');
  const newClassGroupId = String(input.newClassGroupId ?? '').trim();
  if (!newClassGroupId || newClassGroupId === enrolment.classGroupId) {
    throw new TenantAccessError('LIFECYCLE_CLASS_REQUIRED', 'Choose a different class in this school year');
  }
  const target = await client.query(
    `SELECT c.id, c.name, c.academic_year_id
     FROM class_groups c
     WHERE c.id = $1`,
    [newClassGroupId],
  );
  if (!target.rows[0]) {
    throw new TenantAccessError('LIFECYCLE_CLASS_INVALID', 'Destination class was not found');
  }
  if (String(target.rows[0].academic_year_id) !== enrolment.academicYearId) {
    throw new TenantAccessError('LIFECYCLE_CLASS_YEAR', 'Destination class must be in the same academic year');
  }
  await client.query(
    `UPDATE student_enrolments
     SET status = 'transferred', ended_on = $2::date
     WHERE id = $1`,
    [enrolment.id, transferredOn],
  );
  await client.query(
    `INSERT INTO student_enrolments
       (id, student_id, academic_year_id, class_group_id, class_arm_id, status, started_on, created_by)
     VALUES ($1,$2,$3,$4,NULL,'enrolled',$5::date,$6)`,
    [newId(), studentId, enrolment.academicYearId, newClassGroupId, transferredOn, accountId],
  );
  await writeLifecycleEvent(client, {
    studentId,
    accountId,
    eventType: 'transfer_class',
    eventOn: transferredOn,
    fromClassGroupId: enrolment.classGroupId,
    toClassGroupId: newClassGroupId,
    notes: `Class transfer to ${String(target.rows[0].name)}`,
  });
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,'student.transfer_class','student',$3,$4)`,
    [
      newId(),
      accountId,
      studentId,
      `Class transfer ${student.givenName} ${student.familyName} to ${String(target.rows[0].name)}`,
    ],
  );
  return { student: await getStudent(client, studentId) };
}

export async function transferStudentOut(
  client: PoolClient,
  accountId: string,
  studentId: string,
  input: { transferredOn: string; destination: string; reason: string },
): Promise<{ student: StudentProfile }> {
  await assertLifecycleActor(client, accountId, studentId);
  const student = await getStudent(client, studentId);
  if (student.status !== 'active') {
    throw new TenantAccessError('LIFECYCLE_STATE', 'Only active students can be transferred out');
  }
  const transferredOn = requireDate(input.transferredOn, 'Transfer date');
  const destination = String(input.destination ?? '').trim();
  const reason = String(input.reason ?? '').trim();
  if (destination.length < 2 || destination.length > 160) {
    throw new TenantAccessError('LIFECYCLE_DESTINATION', 'Destination school name is required');
  }
  if (!reason) {
    throw new TenantAccessError('LIFECYCLE_REASON_REQUIRED', 'Reason for transfer is required');
  }
  const enrolment = await currentEnrolment(client, studentId);
  if (enrolment) {
    await client.query(
      `UPDATE student_enrolments
       SET status = 'transferred', ended_on = $2::date
       WHERE id = $1`,
      [enrolment.id, transferredOn],
    );
  }
  await client.query(
    `UPDATE student_profiles
     SET status = 'transferred', transfer_on = $2::date, transfer_destination = $3,
         transfer_reason = $4, updated_at = now()
     WHERE id = $1`,
    [studentId, transferredOn, destination.slice(0, 160), reason.slice(0, 2000)],
  );
  await writeLifecycleEvent(client, {
    studentId,
    accountId,
    eventType: 'transfer_out',
    eventOn: transferredOn,
    notes: reason,
    fromClassGroupId: enrolment?.classGroupId ?? null,
    payload: { destination },
  });
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,'student.transfer_out','student',$3,$4)`,
    [
      newId(),
      accountId,
      studentId,
      `Transferred out ${student.givenName} ${student.familyName} → ${destination.slice(0, 80)}`,
    ],
  );
  return { student: await getStudent(client, studentId) };
}

/* —— Profile tab data —— */

export async function listLifeGoals(client: PoolClient, studentId: string) {
  await getStudent(client, studentId);
  const rows = await client.query(
    `SELECT * FROM student_life_goals WHERE student_id = $1 ORDER BY created_at DESC`,
    [studentId],
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    detail: r.detail ? String(r.detail) : null,
    targetOn: r.target_on ? isoDate(r.target_on as Date | string) : null,
    status: String(r.status),
    createdAt: String(r.created_at),
  }));
}

export async function createLifeGoal(
  client: PoolClient,
  accountId: string,
  studentId: string,
  input: { title: string; detail?: string | null; targetOn?: string | null },
) {
  await getStudent(client, studentId);
  const title = String(input.title ?? '').trim();
  if (!title) throw new TenantAccessError('LIFE_GOAL_TITLE', 'Title is required');
  const id = newId();
  await client.query(
    `INSERT INTO student_life_goals (id, student_id, title, detail, target_on, created_by)
     VALUES ($1,$2,$3,$4,$5::date,$6)`,
    [
      id,
      studentId,
      title.slice(0, 200),
      input.detail?.trim()?.slice(0, 2000) || null,
      input.targetOn?.trim() || null,
      accountId,
    ],
  );
  const list = await listLifeGoals(client, studentId);
  return list.find((g) => g.id === id)!;
}

export async function listPreviousTeachers(client: PoolClient, studentId: string) {
  await getStudent(client, studentId);
  const rows = await client.query(
    `SELECT * FROM student_previous_teachers WHERE student_id = $1 ORDER BY ended_on DESC`,
    [studentId],
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    staffProfileId: r.staff_profile_id ? String(r.staff_profile_id) : null,
    staffDisplayName: String(r.staff_display_name),
    classGroupId: r.class_group_id ? String(r.class_group_id) : null,
    className: String(r.class_name),
    academicYearName: r.academic_year_name ? String(r.academic_year_name) : null,
    startedOn: r.started_on ? isoDate(r.started_on as Date | string) : null,
    endedOn: isoDate(r.ended_on as Date | string),
    reason: String(r.reason),
  }));
}

export async function listHealthBundle(client: PoolClient, studentId: string) {
  await getStudent(client, studentId);
  const [records, vaccines, visits] = await Promise.all([
    client.query(
      `SELECT * FROM student_health_records WHERE student_id = $1 ORDER BY record_on DESC`,
      [studentId],
    ),
    client.query(
      `SELECT * FROM student_vaccinations WHERE student_id = $1 ORDER BY given_on DESC`,
      [studentId],
    ),
    client.query(
      `SELECT * FROM student_sickbay_visits WHERE student_id = $1 ORDER BY visited_on DESC`,
      [studentId],
    ),
  ]);
  return {
    records: records.rows.map((r) => ({
      id: String(r.id),
      recordOn: isoDate(r.record_on as Date | string),
      summary: String(r.summary),
      teacherNote: r.teacher_note ? String(r.teacher_note) : null,
    })),
    vaccinations: vaccines.rows.map((r) => ({
      id: String(r.id),
      vaccineName: String(r.vaccine_name),
      givenOn: isoDate(r.given_on as Date | string),
    })),
    sickbayVisits: visits.rows.map((r) => ({
      id: String(r.id),
      visitedOn: isoDate(r.visited_on as Date | string),
      reason: String(r.reason),
      outcome: r.outcome ? String(r.outcome) : null,
    })),
  };
}

export async function addHealthRecord(
  client: PoolClient,
  accountId: string,
  studentId: string,
  input: { recordOn: string; summary: string; teacherNote?: string | null },
) {
  await getStudent(client, studentId);
  const summary = String(input.summary ?? '').trim();
  if (!summary) throw new TenantAccessError('HEALTH_SUMMARY', 'Summary is required');
  const id = newId();
  await client.query(
    `INSERT INTO student_health_records (id, student_id, record_on, summary, teacher_note, created_by)
     VALUES ($1,$2,$3::date,$4,$5,$6)`,
    [
      id,
      studentId,
      requireDate(input.recordOn, 'Record date'),
      summary.slice(0, 4000),
      input.teacherNote?.trim()?.slice(0, 2000) || null,
      accountId,
    ],
  );
  return (await listHealthBundle(client, studentId)).records.find((r) => r.id === id)!;
}

export async function addVaccination(
  client: PoolClient,
  accountId: string,
  studentId: string,
  input: { vaccineName: string; givenOn: string },
) {
  await getStudent(client, studentId);
  const name = String(input.vaccineName ?? '').trim();
  if (!name) throw new TenantAccessError('VACCINE_NAME', 'Vaccine is required');
  const id = newId();
  await client.query(
    `INSERT INTO student_vaccinations (id, student_id, vaccine_name, given_on, created_by)
     VALUES ($1,$2,$3,$4::date,$5)`,
    [id, studentId, name.slice(0, 120), requireDate(input.givenOn, 'Date given'), accountId],
  );
  return (await listHealthBundle(client, studentId)).vaccinations.find((v) => v.id === id)!;
}

export async function addSickbayVisit(
  client: PoolClient,
  accountId: string,
  studentId: string,
  input: { visitedOn: string; reason: string; outcome?: string | null },
) {
  await getStudent(client, studentId);
  const reason = String(input.reason ?? '').trim();
  if (!reason) throw new TenantAccessError('SICKBAY_REASON', 'Reason is required');
  const id = newId();
  await client.query(
    `INSERT INTO student_sickbay_visits (id, student_id, visited_on, reason, outcome, created_by)
     VALUES ($1,$2,$3::date,$4,$5,$6)`,
    [
      id,
      studentId,
      requireDate(input.visitedOn, 'Visit date'),
      reason.slice(0, 2000),
      input.outcome?.trim()?.slice(0, 2000) || null,
      accountId,
    ],
  );
  return (await listHealthBundle(client, studentId)).sickbayVisits.find((v) => v.id === id)!;
}

export async function listBehaviourBundle(client: PoolClient, studentId: string) {
  await getStudent(client, studentId);
  const [records, discipline] = await Promise.all([
    client.query(
      `SELECT * FROM student_behaviour_records WHERE student_id = $1 ORDER BY happened_on DESC`,
      [studentId],
    ),
    client.query(
      `SELECT * FROM student_discipline_actions WHERE student_id = $1 ORDER BY created_at DESC`,
      [studentId],
    ),
  ]);
  return {
    records: records.rows.map((r) => ({
      id: String(r.id),
      kind: String(r.kind),
      body: String(r.body),
      happenedOn: isoDate(r.happened_on as Date | string),
      categoryId: r.category_id ? String(r.category_id) : null,
      categoryName: r.category_name ? String(r.category_name) : null,
      points: r.points == null ? null : Number(r.points),
    })),
    discipline: discipline.rows.map((r) => ({
      id: String(r.id),
      actionType: String(r.action_type),
      reasonStaffOnly: String(r.reason_staff_only),
      status: String(r.status),
      startsOn: r.starts_on ? isoDate(r.starts_on as Date | string) : null,
      endsOn: r.ends_on ? isoDate(r.ends_on as Date | string) : null,
      createdAt: String(r.created_at),
    })),
  };
}

export async function addBehaviourRecord(
  client: PoolClient,
  accountId: string,
  studentId: string,
  input: {
    kind: 'commendation' | 'concern';
    body: string;
    happenedOn: string;
    categoryId?: string | null;
  },
) {
  await getStudent(client, studentId);
  if (!['commendation', 'concern'].includes(input.kind)) {
    throw new TenantAccessError('BEHAVIOUR_KIND', 'Invalid behaviour kind');
  }
  const body = String(input.body ?? '').trim();
  if (!body) throw new TenantAccessError('BEHAVIOUR_BODY', 'What happened is required');
  const settings = await getSchoolControlSettings(client);
  const categories = settings.behaviourPointsEnabled
    ? await listBehaviourPointCategories(client)
    : [];
  const wantedId = String(input.categoryId ?? '').trim();
  const category = wantedId ? (categories.find((c) => c.id === wantedId) ?? null) : null;
  const applied = resolveBehaviourPointsForRecord({
    enabled: settings.behaviourPointsEnabled,
    recordKind: input.kind,
    category,
  });
  const id = newId();
  await client.query(
    `INSERT INTO student_behaviour_records
       (id, student_id, kind, body, happened_on, created_by, category_id, points, category_name)
     VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,$9)`,
    [
      id,
      studentId,
      input.kind,
      body.slice(0, 4000),
      requireDate(input.happenedOn, 'When'),
      accountId,
      applied.categoryId,
      applied.points,
      applied.categoryName,
    ],
  );
  return (await listBehaviourBundle(client, studentId)).records.find((r) => r.id === id)!;
}

export async function proposeDiscipline(
  client: PoolClient,
  accountId: string,
  studentId: string,
  input: {
    actionType: 'warning' | 'detention' | 'suspension' | 'exclusion';
    reasonStaffOnly: string;
    startsOn?: string | null;
    endsOn?: string | null;
  },
) {
  await getStudent(client, studentId);
  const reason = String(input.reasonStaffOnly ?? '').trim();
  if (!reason) throw new TenantAccessError('DISCIPLINE_REASON', 'Reason is required');
  if (!['warning', 'detention', 'suspension', 'exclusion'].includes(input.actionType)) {
    throw new TenantAccessError('DISCIPLINE_TYPE', 'Invalid action type');
  }
  const id = newId();
  await client.query(
    `INSERT INTO student_discipline_actions
       (id, student_id, action_type, reason_staff_only, status, proposed_by, starts_on, ends_on)
     VALUES ($1,$2,$3,$4,'proposed',$5,$6::date,$7::date)`,
    [
      id,
      studentId,
      input.actionType,
      reason.slice(0, 4000),
      accountId,
      input.startsOn?.trim() || null,
      input.endsOn?.trim() || null,
    ],
  );
  return (await listBehaviourBundle(client, studentId)).discipline.find((d) => d.id === id)!;
}

async function isLinkedGuardianAccount(
  client: PoolClient,
  accountId: string,
  studentId: string,
): Promise<boolean> {
  const row = await client.query(
    `SELECT 1
     FROM guardians g
     JOIN student_guardian_links l ON l.guardian_id = g.id
     WHERE g.account_id = $1 AND l.student_id = $2
     LIMIT 1`,
    [accountId, studentId],
  );
  return Boolean(row.rows[0]);
}

async function isLinkedStudentAccount(
  client: PoolClient,
  accountId: string,
  studentId: string,
): Promise<boolean> {
  const row = await client.query(
    `SELECT 1 FROM student_profiles WHERE id = $1 AND account_id = $2 LIMIT 1`,
    [studentId, accountId],
  );
  return Boolean(row.rows[0]);
}

export async function getStudentDetailBundle(client: PoolClient, studentId: string, accountId: string) {
  const student = await getStudent(client, studentId);
  const [enrolments, guardians, promote, classTransfer, lifeGoalsRaw, previousTeachers, health, behaviour, actor, roles] =
    await Promise.all([
      listEnrolments(client, studentId),
      listGuardianLinks(client, studentId),
      listPromoteOptions(client, studentId),
      listClassTransferOptions(client, studentId),
      listLifeGoals(client, studentId),
      listPreviousTeachers(client, studentId),
      listHealthBundle(client, studentId),
      listBehaviourBundle(client, studentId),
      resolveLifecycleActor(client, accountId, studentId),
      listAccountRoles(client, accountId),
    ]);
  const [controlSettings, behaviourCategories] = await Promise.all([
    getSchoolControlSettings(client),
    listBehaviourPointCategories(client),
  ]);

  const current = await currentEnrolment(client, studentId);
  const currentFormTeacher = current
    ? await formTeacherForClass(client, current.classGroupId)
    : null;

  const enrichedEnrolments = await Promise.all(
    enrolments.map(async (en) => {
      const meta = await client.query(
        `SELECT c.name AS class_name, g.display_name AS grade_name, y.name AS year_name
         FROM class_groups c
         JOIN grade_levels g ON g.id = c.grade_level_id
         JOIN academic_years y ON y.id = c.academic_year_id
         WHERE c.id = $1`,
        [en.classGroupId],
      );
      const r = meta.rows[0] as Record<string, unknown> | undefined;
      const isCurrent = en.status === 'enrolled' && (!current || en.id === current.id);
      let assignedTeacher: {
        staffProfileId: string;
        displayName: string;
        accountId: string | null;
      } | null = null;
      if (isCurrent && currentFormTeacher) {
        assignedTeacher = {
          staffProfileId: currentFormTeacher.staffProfileId,
          displayName: currentFormTeacher.displayName,
          accountId: currentFormTeacher.accountId,
        };
      } else {
        const past = previousTeachers.find((t) => t.classGroupId === en.classGroupId);
        if (past) {
          assignedTeacher = {
            staffProfileId: past.staffProfileId ?? '',
            displayName: past.staffDisplayName,
            accountId: null,
          };
        } else {
          const ft = await formTeacherForClass(client, en.classGroupId);
          if (ft) {
            assignedTeacher = {
              staffProfileId: ft.staffProfileId,
              displayName: ft.displayName,
              accountId: ft.accountId,
            };
          }
        }
      }
      return {
        ...en,
        className: r ? String(r.class_name) : en.classGroupId,
        gradeName: r ? String(r.grade_name) : null,
        yearName: r ? String(r.year_name) : null,
        isCurrent,
        assignedTeacher,
      };
    }),
  );

  const isAdmin = roles.includes('school_admin');
  const isFormTeacher = actor.allowed && actor.via === 'form_teacher';
  const isGuardian = await isLinkedGuardianAccount(client, accountId, studentId);
  const isStudentSelf = await isLinkedStudentAccount(client, accountId, studentId);
  // Life Goals: guardian/parent, current class teacher, student, school owner/admin only.
  const canViewLifeGoalsStrict =
    isAdmin || isFormTeacher || isGuardian || isStudentSelf;

  const canGraduate =
    actor.allowed &&
    student.status === 'active' &&
    !!current &&
    isGraduateEligibleGrade(current.gradeCode, current.gradeName);

  const canViewFees =
    isAdmin ||
    roles.includes('bursar') ||
    roles.includes('accounts') ||
    isGuardian;
  const canEditFees =
    isAdmin || roles.includes('bursar') || roles.includes('accounts');

  let feeAccounts: Awaited<ReturnType<typeof listStudentFeeAccounts>> | null = null;
  if (canViewFees) {
    feeAccounts = await listStudentFeeAccounts(client, accountId, studentId);
  }

  const feeRiskSuggested = suggestFeePaymentRiskFromAccounts(
    (feeAccounts?.rows ?? []).map((row) => ({
      status: row.accountStatus === 'voided' ? 'voided' : 'issued',
      settlement: row.settlement,
      academicTermId: `${row.yearName ?? ''}:${row.termName ?? ''}`,
      accountStatus: row.accountStatus,
    })),
  );
  const effectiveRisk = student.feePaymentRisk ?? feeRiskSuggested.value;
  const riskLabel =
    effectiveRisk === 'too_new'
      ? 'Too new to say'
      : effectiveRisk === 'low'
        ? 'Low'
        : effectiveRisk === 'medium'
          ? 'Medium'
          : effectiveRisk === 'high'
            ? 'High'
            : effectiveRisk === 'critical'
              ? 'Critical'
              : feeRiskSuggested.label;

  return {
    student,
    enrolments: enrichedEnrolments,
    guardians,
    promote,
    classTransfer,
    lifeGoals: canViewLifeGoalsStrict ? lifeGoalsRaw : [],
    previousTeachers,
    health,
    behaviour: staffMayViewStudentBehaviour(roles)
      ? {
          ...behaviour,
          pointsEnabled: controlSettings.behaviourPointsEnabled,
          categories: behaviourCategories,
        }
      : { records: [], discipline: [], pointsEnabled: false, categories: [] },
    feeAccounts,
    feePaymentRisk: {
      stored: student.feePaymentRisk,
      suggested: feeRiskSuggested,
      effective: effectiveRisk,
      label: riskLabel,
      detail:
        student.feePaymentRisk
          ? 'From bursary / fee accounts'
          : feeRiskSuggested.detail,
    },
    currentFormTeacher: currentFormTeacher
      ? {
          staffProfileId: currentFormTeacher.staffProfileId,
          displayName: currentFormTeacher.displayName,
          accountId: currentFormTeacher.accountId,
        }
      : null,
    capabilities: {
      canLifecycle: actor.allowed,
      canGraduate,
      canEditProfile: isAdmin,
      canWriteCare:
        isAdmin || roles.includes('teacher') || actor.allowed,
      canViewLifeGoals: canViewLifeGoalsStrict,
      canWriteLifeGoals: canViewLifeGoalsStrict && (isAdmin || isFormTeacher || isStudentSelf || isGuardian),
      canViewFees,
      canEditFees,
      lifecycleVia: actor.allowed ? actor.via : null,
    },
  };
}

