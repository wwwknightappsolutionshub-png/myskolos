import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ProvisioningError, TenantAccessError, TenantResolutionError } from '../errors.js';
import {
  createPasswordResetToken,
  consumePasswordResetToken,
  createSchoolAccount,
  loginSchoolAccount,
  logoutSession,
  resolveSession,
} from '../school-auth.js';
import {
  requestSupportGrant,
  approveSupportGrant,
  revokeSupportGrant,
  assertActiveSupportGrant,
} from '../support-grants.js';
import { newId } from '../migrate.js';
import { createTestEnv, destroyTestEnv, type TestEnv } from './test-harness.js';
import { hashPassword } from '../password.js';
import {
  createAcademicTerm,
  createAcademicYearRecord,
  createClassGroup,
  createClassSubjectOffering,
  createGradeLevel,
  createSubject,
  listGradeLevels,
  listSubjects,
} from '../academics.js';
import {
  assertArmBelongsToClass,
  createCampus,
  createClassArm,
  getDefaultCampus,
  listCampuses,
  updateCampus,
} from '../campuses.js';
import {
  convertApplicationToEnrolment,
  createApplication,
  decideApplication,
  getApplication,
  getStudent,
  listApplications,
  createStudentDirect,
  listEnrolments,
  listGuardianLinks,
  listStudents,
} from '../admissions.js';
import {
  attendanceCalendarToday,
  getAttendanceRegister,
  getStudentAttendanceHistory,
  saveAttendanceRegister,
} from '../attendance.js';
import {
  createStaffProfile,
  getStaffProfile,
  listStaffProfiles,
  updateStaffProfile,
} from '../staff.js';
import {
  assertCanManageClassRegister,
  createFormTeacherAssignment,
  createTeachingAssignment,
  listFormTeacherAssignments,
  updateFormTeacherAssignment,
  updateTeachingAssignment,
} from '../assignments.js';
import { createAssessment, getAssessmentScorebook, saveAssessmentScores } from '../assessments.js';
import {
  finalizeResultSnapshot,
  generateResultDrafts,
  getResultSnapshot,
  listResultHistory,
  previewOfferingTermResults,
  publishResultSnapshot,
  supersedeResultSnapshot,
} from '../results.js';
import {
  createFeeSchedule,
  generateInvoices,
  getInvoice,
  recordManualPayment,
  recordPaymentRefund,
  reversePayment,
  setFeeScheduleStatus,
  updateFeeSchedule,
} from '../fees.js';
import {
  calculateDraftPayrollRun,
  createDraftPayrollRun,
  createPayPeriod,
  getPayrollRun,
  listStaffPayItems,
  replaceStaffPayItems,
} from '../payroll.js';
import { computeMonthlyPayeKobo } from '../paye.js';
import {
  archiveAnnouncement,
  createAnnouncementDraft,
  getAnnouncement,
  listAnnouncements,
  publishAnnouncement,
} from '../announcements.js';
import {
  getPortalInvoice,
  getPortalStudent,
  getStaffPortalHome,
  listPortalChildren,
  listPortalInvoices,
  listPortalPublishedResults,
  provisionGuardianPortalAccess,
  provisionStudentPortalAccess,
} from '../portals.js';
import {
  addPortalPickup,
  getPortalChildTools,
  getPortalFamilyHome,
} from '../portal-family.js';
import { downloadSchoolDocument, listSchoolDocuments, uploadSchoolDocument } from '../documents.js';
import {
  commitStudentImportAtomic,
  getImportJob,
  listImportJobs,
  uploadStudentImport,
} from '../imports.js';
import {
  buildEnrolmentCsv,
  enrolmentReport,
  feesReport,
  listReportCapabilities,
  staffReport,
} from '../reports.js';
import { resetFileScannerForTests } from '../file-scan.js';
import { resetPrivateObjectStoreForTests } from '../file-storage.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let env: TestEnv;

before(async () => {
  process.env.FILE_SCANNER = 'test_fixture';
  process.env.PRIVATE_FILE_ROOT = mkdtempSync(join(tmpdir(), 'myskolos-docs-'));
  resetFileScannerForTests();
  resetPrivateObjectStoreForTests();
  env = await createTestEnv();
});

after(async () => {
  if (env) await destroyTestEnv(env);
});

/** Avoid colliding with provisioned default KG1–SSS3 codes/sequences (1–14). */
async function isolationGrade(
  client: import('pg').PoolClient,
  accountId: string,
  tag: string,
) {
  const existing = await listGradeLevels(client);
  const maxSeq = existing.reduce((m, g) => Math.max(m, g.sequenceNo), 0);
  const code = `ISO${tag}`.replace(/[^A-Za-z0-9]/g, '').slice(0, 16);
  return createGradeLevel(client, accountId, {
    code,
    displayName: `Isolation ${tag}`,
    educationStage: 'JSS',
    sequenceNo: maxSeq + 1,
  });
}

async function isolationSubject(
  client: import('pg').PoolClient,
  accountId: string,
  tag: string,
) {
  const existing = await listSubjects(client);
  const codeBase = `IS${tag}`.replace(/[^A-Za-z0-9]/g, '').slice(0, 10);
  let code = codeBase;
  let n = 0;
  while (existing.some((s) => s.code.toLowerCase() === code.toLowerCase())) {
    n += 1;
    code = `${codeBase}${n}`.slice(0, 12);
  }
  return createSubject(client, accountId, { code, name: `Isolation ${tag}` });
}

test('TEN-01: provision two schools; same email independent; sessions isolated', async () => {
  const schoolA = await env.provisioner.provision({
    displayName: 'Test School A',
    slug: 'test-a',
    primaryHost: 'school-a.test.localhost',
  });
  const schoolB = await env.provisioner.provision({
    displayName: 'Test School B',
    slug: 'test-b',
    primaryHost: 'school-b.test.localhost',
  });
  assert.equal(schoolA.lifecycleState, 'ACTIVE');
  assert.equal(schoolB.lifecycleState, 'ACTIVE');
  assert.notEqual(schoolA.dbName, schoolB.dbName);

  const email = 'shared.parent@example.test';
  const passwordA = 'Correct-Horse-A-99!';
  const passwordB = 'Correct-Horse-B-99!';

  await env.connections.withTenantClient(schoolA, async (client) => {
    await createSchoolAccount(client, {
      email,
      password: passwordA,
      displayName: 'Parent A',
    });
  });
  await env.connections.withTenantClient(schoolB, async (client) => {
    await createSchoolAccount(client, {
      email,
      password: passwordB,
      displayName: 'Parent B',
    });
  });

  const loginOpts = {
    idleMinutes: 30,
    absoluteHours: 12,
    createMfaChallenge: async () => ({
      token: 'unused',
      expiresAt: new Date(Date.now() + 60_000),
    }),
  };

  const sessionA = await env.connections.withTenantClient(schoolA, (client) =>
    loginSchoolAccount(client, { email, password: passwordA, ...loginOpts }),
  );
  const sessionB = await env.connections.withTenantClient(schoolB, (client) =>
    loginSchoolAccount(client, { email, password: passwordB, ...loginOpts }),
  );
  assert.equal(sessionA.kind, 'enrollment_required');
  assert.equal(sessionB.kind, 'enrollment_required');
  assert.equal(sessionA.session.authLevel, 'enrollment_required');

  // School B password does not authenticate to School A
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        loginSchoolAccount(client, { email, password: passwordB, ...loginOpts }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'AUTH_FAILED',
  );

  // School A session token is meaningless in School B DB
  const resolvedOnB = await env.connections.withTenantClient(schoolB, (client) =>
    resolveSession(client, sessionA.session.token),
  );
  assert.equal(resolvedOnB, null);

  const resolvedOnA = await env.connections.withTenantClient(schoolA, (client) =>
    resolveSession(client, sessionA.session.token),
  );
  assert.ok(resolvedOnA);
  assert.equal(resolvedOnA.accountId, sessionA.session.accountId);

  // Host resolution
  const byHostA = await env.registry.resolveActiveByHost('school-a.test.localhost');
  assert.equal(byHostA.id, schoolA.id);

  await assert.rejects(
    () => env.registry.resolveActiveByHost('unknown.test.localhost'),
    (err: unknown) => err instanceof TenantResolutionError && err.code === 'TENANT_UNKNOWN',
  );

  // Client DB override rejected on jobs
  assert.throws(
    () =>
      env.connections.assertTrustedJobTenant(schoolA.id, {
        tenantId: schoolA.id,
        databaseUrl: 'postgres://evil/evil',
      }),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'JOB_DB_OVERRIDE',
  );
  assert.throws(
    () =>
      env.connections.assertTrustedJobTenant(schoolA.id, {
        tenantId: schoolB.id,
      }),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'JOB_TENANT_MISMATCH',
  );

  // Suspended tenant cannot resolve as ACTIVE
  await env.provisioner.suspend(schoolA.id);
  await assert.rejects(
    () => env.registry.resolveActiveByHost('school-a.test.localhost'),
    (err: unknown) => err instanceof TenantResolutionError && err.code === 'TENANT_SUSPENDED',
  );
  await env.provisioner.reactivate(schoolA.id);

  // Password reset single-use
  const reset = await env.connections.withTenantClient(schoolB, (client) =>
    createPasswordResetToken(client, email),
  );
  assert.ok(reset);
  await env.connections.withTenantClient(schoolB, (client) =>
    consumePasswordResetToken(client, reset.token, 'New-Password-B-99!'),
  );
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolB, (client) =>
        consumePasswordResetToken(client, reset.token, 'Another-Password-99!'),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'RESET_INVALID',
  );

  // Logout
  await env.connections.withTenantClient(schoolB, (client) =>
    logoutSession(client, sessionB.session.token),
  );
  const afterLogout = await env.connections.withTenantClient(schoolB, (client) =>
    resolveSession(client, sessionB.session.token),
  );
  assert.equal(afterLogout, null);

  // Support grant: request → independent approve → use; self-approve/revoke denied paths
  const requester = newId();
  const approver = newId();
  const passwordHash = await hashPassword('Platform-Admin-99!');
  const reqEmail = `requester.${requester.slice(0, 8)}@platform.test`;
  const apprEmail = `approver.${approver.slice(0, 8)}@platform.test`;
  await env.controlPool.query(
    `INSERT INTO platform_accounts (id, email_normalized, password_hash, status)
     VALUES ($1,$4,$3,'active'), ($2,$5,$3,'active')`,
    [requester, approver, passwordHash, reqEmail, apprEmail],
  );

  await assert.rejects(
    () =>
      assertActiveSupportGrant(env.controlPool, {
        tenantId: schoolB.id,
        platformAccountId: requester,
        recordUse: false,
      }),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'SUPPORT_DENIED',
  );

  const pending = await requestSupportGrant(env.controlPool, {
    tenantId: schoolB.id,
    requesterId: requester,
    purpose: 'debug tenant ops',
    ticketRef: 'T-1',
    durationMinutes: 30,
    dataDomains: ['tenant_operations'],
  });
  assert.equal(pending.status, 'pending');

  // Pending grant cannot be used
  await assert.rejects(
    () =>
      assertActiveSupportGrant(env.controlPool, {
        tenantId: schoolB.id,
        platformAccountId: requester,
        recordUse: false,
      }),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'SUPPORT_DENIED',
  );

  // Self-approval denied
  await assert.rejects(
    () =>
      approveSupportGrant(env.controlPool, {
        grantId: pending.id,
        approverId: requester,
      }),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'GRANT_SELF_APPROVAL',
  );

  const approved = await approveSupportGrant(env.controlPool, {
    grantId: pending.id,
    approverId: approver,
  });
  assert.equal(approved.status, 'approved');
  assert.equal(approved.approverPlatformAccountId, approver);

  await assertActiveSupportGrant(env.controlPool, {
    tenantId: schoolB.id,
    platformAccountId: requester,
    requiredDomain: 'tenant_operations',
  });

  // Wrong domain denied
  await assert.rejects(
    () =>
      assertActiveSupportGrant(env.controlPool, {
        tenantId: schoolB.id,
        platformAccountId: requester,
        requiredDomain: 'finance',
        recordUse: false,
      }),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'SUPPORT_DENIED',
  );

  // Cross-tenant support denied
  await assert.rejects(
    () =>
      assertActiveSupportGrant(env.controlPool, {
        tenantId: schoolA.id,
        platformAccountId: requester,
        recordUse: false,
      }),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'SUPPORT_DENIED',
  );

  await revokeSupportGrant(env.controlPool, {
    grantId: approved.id,
    actorId: approver,
    reason: 'incident closed',
  });
  await assert.rejects(
    () =>
      assertActiveSupportGrant(env.controlPool, {
        tenantId: schoolB.id,
        platformAccountId: requester,
        recordUse: false,
      }),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'SUPPORT_DENIED',
  );
});

test('TEN-01: failed provisioning does not leave ACTIVE tenant', async () => {
  await assert.rejects(
    () =>
      env.provisioner.provision({
        displayName: 'Bad Host School',
        slug: 'test-bad-host',
        primaryHost: 'evil.example.com',
      }),
    (err: unknown) => err instanceof ProvisioningError && err.code === 'HOST_NOT_TRUSTED_SUFFIX',
  );
  const row = await env.controlPool.query(
    `SELECT lifecycle_state FROM tenants WHERE slug = 'test-bad-host'`,
  );
  assert.equal(row.rowCount, 0);

  // Bare / leading-dot hosts are healed from slug (permanent Create-school fix).
  const healed = await env.provisioner.provision({
    displayName: 'Bare Suffix School',
    slug: 'test-bare-host',
    primaryHost: '.test.localhost',
  });
  assert.equal(healed.primaryHost, 'test-bare-host.test.localhost');
});

test('ADM-01/STD-01: conversion is transactional and school-local', async () => {
  const schoolA = await env.provisioner.provision({
    displayName: 'Admissions School A',
    slug: 'test-adm-a',
    primaryHost: 'adm-a.test.localhost',
  });
  const schoolB = await env.provisioner.provision({
    displayName: 'Admissions School B',
    slug: 'test-adm-b',
    primaryHost: 'adm-b.test.localhost',
  });
  const password = 'Adm-School-99!';
  const accountA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: 'admin.adm@example.test',
      password,
      displayName: 'Admin A',
    }),
  );
  await env.connections.withTenantClient(schoolB, (client) =>
    createSchoolAccount(client, {
      email: 'admin.adm@example.test',
      password,
      displayName: 'Admin B',
    }),
  );

  const ctxA = await env.connections.withTenantClient(schoolA, async (client) => {
    const year = await createAcademicYearRecord(client, accountA.id, {
      name: '2026/2027',
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
    });
    const grade = await isolationGrade(client, accountA.id, 'ADM');
    const klass = await createClassGroup(client, accountA.id, {
      academicYearId: year.id,
      gradeLevelId: grade.id,
      name: 'JSS1 A',
    });
    const application = await createApplication(client, accountA.id, {
      academicYearId: year.id,
      givenName: 'Ada',
      familyName: 'Okeke',
      dateOfBirth: '2015-04-12',
      guardian: {
        givenName: 'Chidi',
        familyName: 'Okeke',
        relationship: 'father',
        email: 'chidi.okeke@example.test',
      },
    });
    return { year, klass, application };
  });

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        convertApplicationToEnrolment(client, accountA.id, ctxA.application.id, ctxA.klass.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'ENROLMENT_INVALID',
  );

  await env.connections.withTenantClient(schoolA, async (client) => {
    await decideApplication(client, accountA.id, ctxA.application.id, 'offer');
    await decideApplication(client, accountA.id, ctxA.application.id, 'accept');
  });

  await env.connections.withTenantClient(schoolA, async (client) => {
    await client.query(
      `INSERT INTO identifier_sequences (kind, year_key, next_value)
       VALUES ('student', '2026', 1)
       ON CONFLICT (kind, year_key) DO UPDATE SET next_value = 1`,
    );
    await client.query(
      `INSERT INTO student_profiles (id, admission_number, given_name, family_name, date_of_birth, created_by)
       VALUES ($1,'STU-2026-0001','Collision','Student','2010-01-01',$2)`,
      [newId(), accountA.id],
    );
  });

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        convertApplicationToEnrolment(client, accountA.id, ctxA.application.id, ctxA.klass.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'ENROLMENT_FAILED',
  );
  const stillAccepted = await env.connections.withTenantClient(schoolA, (client) =>
    getApplication(client, ctxA.application.id),
  );
  assert.equal(stillAccepted.status, 'accepted');
  assert.equal(stillAccepted.studentId, null);

  await env.connections.withTenantClient(schoolA, async (client) => {
    await client.query(
      `UPDATE identifier_sequences SET next_value = 2 WHERE kind = 'student' AND year_key = '2026'`,
    );
  });

  const converted = await env.connections.withTenantClient(schoolA, (client) =>
    convertApplicationToEnrolment(client, accountA.id, ctxA.application.id, ctxA.klass.id),
  );
  assert.equal(converted.application.status, 'enrolled');
  assert.ok(converted.student.id);

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        convertApplicationToEnrolment(client, accountA.id, ctxA.application.id, ctxA.klass.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'ALREADY_ENROLLED',
  );

  const studentsA = await env.connections.withTenantClient(schoolA, (client) =>
    listStudents(client),
  );
  const studentsB = await env.connections.withTenantClient(schoolB, (client) =>
    listStudents(client),
  );
  assert.equal(studentsA.students.filter((s) => s.id === converted.student.id).length, 1);
  assert.equal(studentsB.students.length, 0);
  const appsB = await env.connections.withTenantClient(schoolB, (client) =>
    listApplications(client),
  );
  assert.equal(appsB.applications.length, 0);

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolB, (client) =>
        getStudent(client, converted.student.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'STUDENT_NOT_FOUND',
  );

  const enrolments = await env.connections.withTenantClient(schoolA, (client) =>
    listEnrolments(client, converted.student.id),
  );
  assert.equal(enrolments.length, 1);
});

test('ATT-01: registers are enrolment-scoped and school-local', async () => {
  const schoolA = await env.provisioner.provision({
    displayName: 'Attendance School A',
    slug: 'test-att-a',
    primaryHost: 'att-a.test.localhost',
  });
  const schoolB = await env.provisioner.provision({
    displayName: 'Attendance School B',
    slug: 'test-att-b',
    primaryHost: 'att-b.test.localhost',
  });
  const password = 'Att-School-99!';
  const accountA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: 'admin.att@example.test',
      password,
      displayName: 'Admin A',
    }),
  );
  await env.connections.withTenantClient(schoolB, (client) =>
    createSchoolAccount(client, {
      email: 'admin.att@example.test',
      password,
      displayName: 'Admin B',
    }),
  );

  const ctx = await env.connections.withTenantClient(schoolA, async (client) => {
    const year = await createAcademicYearRecord(client, accountA.id, {
      name: '2026/2027',
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
    });
    const grade = await isolationGrade(client, accountA.id, 'ATT');
    const classA = await createClassGroup(client, accountA.id, {
      academicYearId: year.id,
      gradeLevelId: grade.id,
      name: 'JSS1 A',
    });
    const classB = await createClassGroup(client, accountA.id, {
      academicYearId: year.id,
      gradeLevelId: grade.id,
      name: 'JSS1 B',
    });
    const s1 = await createStudentDirect(client, accountA.id, {
      academicYearId: year.id,
      classGroupId: classA.id,
      givenName: 'Ada',
      familyName: 'Okeke',
      dateOfBirth: '2015-04-12',
      guardian: {
        givenName: 'Chidi',
        familyName: 'Okeke',
        relationship: 'father',
        email: 'chidi.att@example.test',
      },
    });
    const s2 = await createStudentDirect(client, accountA.id, {
      academicYearId: year.id,
      classGroupId: classA.id,
      givenName: 'Bola',
      familyName: 'Ade',
      dateOfBirth: '2015-05-01',
      guardian: {
        givenName: 'Yemi',
        familyName: 'Ade',
        relationship: 'mother',
        email: 'yemi.att@example.test',
      },
    });
    const other = await createStudentDirect(client, accountA.id, {
      academicYearId: year.id,
      classGroupId: classB.id,
      givenName: 'Chika',
      familyName: 'Ibe',
      dateOfBirth: '2015-06-01',
      guardian: {
        givenName: 'Ngozi',
        familyName: 'Ibe',
        relationship: 'mother',
        email: 'ngozi.att@example.test',
      },
    });
    return { year, classA, classB, s1, s2, other };
  });

  const date = attendanceCalendarToday();
  const roster = await env.connections.withTenantClient(schoolA, (client) =>
    getAttendanceRegister(client, ctx.classA.id, date),
  );
  assert.equal(roster.pupils.length, 2);
  assert.equal(
    roster.pupils.some((p) => p.studentId === ctx.other.student.id),
    false,
  );

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        saveAttendanceRegister(client, accountA.id, {
          classGroupId: ctx.classA.id,
          date,
          records: [{ studentId: ctx.other.student.id, status: 'present' }],
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'ATTENDANCE_NOT_ENROLLED',
  );

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        saveAttendanceRegister(client, accountA.id, {
          classGroupId: ctx.classA.id,
          date,
          records: [{ studentId: ctx.s1.student.id, status: 'half-day' }],
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'ATTENDANCE_STATUS_INVALID',
  );

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        saveAttendanceRegister(client, accountA.id, {
          classGroupId: ctx.classA.id,
          date: '2025-01-01',
          records: [{ studentId: ctx.s1.student.id, status: 'present' }],
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'ATTENDANCE_DATE_INVALID',
  );

  const saved = await env.connections.withTenantClient(schoolA, (client) =>
    saveAttendanceRegister(client, accountA.id, {
      classGroupId: ctx.classA.id,
      date,
      records: [
        { studentId: ctx.s1.student.id, status: 'present' },
        { studentId: ctx.s2.student.id, status: 'absent' },
      ],
    }),
  );
  assert.equal(saved.summary.present, 1);
  assert.equal(saved.summary.absent, 1);

  const [first, second] = await Promise.all([
    env.connections.withTenantClient(schoolA, (client) =>
      saveAttendanceRegister(client, accountA.id, {
        classGroupId: ctx.classA.id,
        date,
        records: [{ studentId: ctx.s1.student.id, status: 'late' }],
      }),
    ),
    env.connections.withTenantClient(schoolA, (client) =>
      saveAttendanceRegister(client, accountA.id, {
        classGroupId: ctx.classA.id,
        date,
        records: [{ studentId: ctx.s2.student.id, status: 'excused' }],
      }),
    ),
  ]);
  assert.ok(first.sessionId);
  assert.equal(first.sessionId, second.sessionId);

  const afterConcurrent = await env.connections.withTenantClient(schoolA, (client) =>
    getAttendanceRegister(client, ctx.classA.id, date),
  );
  assert.equal(afterConcurrent.pupils.length, 2);
  const s1 = afterConcurrent.pupils.find((p) => p.studentId === ctx.s1.student.id);
  const s2 = afterConcurrent.pupils.find((p) => p.studentId === ctx.s2.student.id);
  assert.ok(s1?.status === 'late' || s1?.status === 'present');
  assert.ok(s2?.status === 'excused' || s2?.status === 'absent');

  const enrolments = await env.connections.withTenantClient(schoolA, (client) =>
    listEnrolments(client, ctx.s1.student.id),
  );
  await env.connections.withTenantClient(schoolA, async (client) => {
    await client.query(
      `UPDATE student_enrolments SET status = 'withdrawn', ended_on = $2::date WHERE id = $1`,
      [enrolments[0]!.id, '2026-11-10'],
    );
  });
  const later = await env.connections.withTenantClient(schoolA, (client) =>
    getAttendanceRegister(client, ctx.classA.id, '2026-11-15'),
  );
  assert.equal(
    later.pupils.some((p) => p.studentId === ctx.s1.student.id),
    false,
  );
  const history = await env.connections.withTenantClient(schoolA, (client) =>
    getStudentAttendanceHistory(client, ctx.s1.student.id),
  );
  assert.equal(
    history.history.some((h) => h.date === date),
    true,
  );

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolB, (client) =>
        getAttendanceRegister(client, ctx.classA.id, date),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'CLASS_NOT_FOUND',
  );
});

test('ACA-01/ATT-01: form-teacher assignments are school-local and gate registers', async () => {
  const schoolA = await env.provisioner.provision({
    displayName: 'Assign School A',
    slug: 'test-asg-a',
    primaryHost: 'asg-a.test.localhost',
  });
  const schoolB = await env.provisioner.provision({
    displayName: 'Assign School B',
    slug: 'test-asg-b',
    primaryHost: 'asg-b.test.localhost',
  });
  const password = 'Asg-School-99!';
  const adminA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: 'admin.asg@example.test',
      password,
      displayName: 'Admin A',
    }),
  );
  const teacherA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: 'teacher.asg@example.test',
      password,
      displayName: 'Teacher A',
      roleId: 'teacher',
    }),
  );
  const subjectTeacher = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: 'subject.asg@example.test',
      password,
      displayName: 'Subject Teacher',
      roleId: 'teacher',
    }),
  );
  await env.connections.withTenantClient(schoolB, (client) =>
    createSchoolAccount(client, {
      email: 'admin.asg@example.test',
      password,
      displayName: 'Admin B',
    }),
  );

  const ctx = await env.connections.withTenantClient(schoolA, async (client) => {
    const year = await createAcademicYearRecord(client, adminA.id, {
      name: '2026/2027',
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
    });
    const grade = await isolationGrade(client, adminA.id, 'ASG');
    const classA = await createClassGroup(client, adminA.id, {
      academicYearId: year.id,
      gradeLevelId: grade.id,
      name: 'ASG 1A',
    });
    const classB = await createClassGroup(client, adminA.id, {
      academicYearId: year.id,
      gradeLevelId: grade.id,
      name: 'ASG 1B',
    });
    const subject = await isolationSubject(client, adminA.id, 'MTH');
    const offering = await createClassSubjectOffering(client, adminA.id, {
      classGroupId: classA.id,
      subjectId: subject.id,
    });
    const staff = await createStaffProfile(client, adminA.id, {
      givenName: 'Ada',
      familyName: 'Form',
      accountId: teacherA.id,
    });
    const subjectStaff = await createStaffProfile(client, adminA.id, {
      givenName: 'Bola',
      familyName: 'Subject',
      accountId: subjectTeacher.id,
    });
    await createStudentDirect(client, adminA.id, {
      academicYearId: year.id,
      classGroupId: classA.id,
      givenName: 'Chika',
      familyName: 'Pupil',
      dateOfBirth: '2015-04-12',
      guardian: {
        givenName: 'Guard',
        familyName: 'Pupil',
        relationship: 'mother',
        email: 'guard.asg@example.test',
      },
    });
    return { year, classA, classB, offering, staff, subjectStaff };
  });

  const date = '2026-11-02';
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        assertCanManageClassRegister(client, teacherA.id, ctx.classA.id, date),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'REGISTER_SCOPE_REQUIRED',
  );

  const form = await env.connections.withTenantClient(schoolA, (client) =>
    createFormTeacherAssignment(client, adminA.id, {
      staffProfileId: ctx.staff.id,
      classGroupId: ctx.classA.id,
      startsOn: '2026-09-01',
    }),
  );
  assert.equal(form.status, 'active');
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        createFormTeacherAssignment(client, adminA.id, {
          staffProfileId: ctx.subjectStaff.id,
          classGroupId: ctx.classA.id,
          startsOn: '2026-09-01',
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'FORM_TEACHER_CONFLICT',
  );

  await env.connections.withTenantClient(schoolA, (client) =>
    createTeachingAssignment(client, adminA.id, {
      staffProfileId: ctx.subjectStaff.id,
      classSubjectOfferingId: ctx.offering.id,
      startsOn: '2026-09-01',
    }),
  );

  await env.connections.withTenantClient(schoolA, (client) =>
    assertCanManageClassRegister(client, teacherA.id, ctx.classA.id, date),
  );
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        assertCanManageClassRegister(client, teacherA.id, ctx.classB.id, date),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'REGISTER_SCOPE_REQUIRED',
  );
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        assertCanManageClassRegister(client, subjectTeacher.id, ctx.classA.id, date),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'REGISTER_SCOPE_REQUIRED',
  );

  await env.connections.withTenantClient(schoolA, (client) =>
    updateFormTeacherAssignment(client, adminA.id, form.id, {
      status: 'ended',
      endsOn: '2026-11-01',
    }),
  );
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        assertCanManageClassRegister(client, teacherA.id, ctx.classA.id, date),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'REGISTER_SCOPE_REQUIRED',
  );
  const ended = await env.connections.withTenantClient(schoolA, (client) =>
    listFormTeacherAssignments(client),
  );
  assert.equal(
    ended.some((a) => a.id === form.id && a.status === 'ended'),
    true,
  );

  const restored = await env.connections.withTenantClient(schoolA, (client) =>
    createFormTeacherAssignment(client, adminA.id, {
      staffProfileId: ctx.staff.id,
      classGroupId: ctx.classA.id,
      startsOn: '2026-09-01',
    }),
  );
  await env.connections.withTenantClient(schoolA, (client) =>
    updateStaffProfile(client, ctx.staff.id, { employmentStatus: 'suspended' }),
  );
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        assertCanManageClassRegister(client, teacherA.id, ctx.classA.id, date),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'REGISTER_SCOPE_REQUIRED',
  );
  const stillThere = await env.connections.withTenantClient(schoolA, (client) =>
    listFormTeacherAssignments(client),
  );
  assert.equal(
    stillThere.some((a) => a.id === restored.id),
    true,
  );

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolB, (client) =>
        createFormTeacherAssignment(client, adminA.id, {
          staffProfileId: ctx.staff.id,
          classGroupId: ctx.classA.id,
          startsOn: '2026-09-01',
        }),
      ),
    (err: unknown) =>
      err instanceof TenantAccessError &&
      (err.code === 'STAFF_NOT_FOUND' || err.code === 'CLASS_NOT_FOUND'),
  );
});

test('ASM-01: assessments and scores are assignment-scoped and school-local', async () => {
  const schoolA = await env.provisioner.provision({
    displayName: 'Assess School A',
    slug: 'test-asm-a',
    primaryHost: 'asm-a.test.localhost',
  });
  const schoolB = await env.provisioner.provision({
    displayName: 'Assess School B',
    slug: 'test-asm-b',
    primaryHost: 'asm-b.test.localhost',
  });
  const password = 'Asm-School-99!';
  const adminA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: 'admin.asm@example.test',
      password,
      displayName: 'Admin A',
    }),
  );
  const teacherA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: 'teacher.asm@example.test',
      password,
      displayName: 'Teacher A',
      roleId: 'teacher',
    }),
  );
  const formOnly = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: 'form.asm@example.test',
      password,
      displayName: 'Form Only',
      roleId: 'teacher',
    }),
  );
  await env.connections.withTenantClient(schoolB, (client) =>
    createSchoolAccount(client, {
      email: 'admin.asm@example.test',
      password,
      displayName: 'Admin B',
    }),
  );

  const ctx = await env.connections.withTenantClient(schoolA, async (client) => {
    const year = await createAcademicYearRecord(client, adminA.id, {
      name: '2026/2027',
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
    });
    const term = await createAcademicTerm(client, adminA.id, {
      academicYearId: year.id,
      name: 'Term 1',
      startsOn: '2026-09-01',
      endsOn: '2026-12-15',
      sequenceNo: 1,
    });
    const grade = await isolationGrade(client, adminA.id, 'ASM');
    const classA = await createClassGroup(client, adminA.id, {
      academicYearId: year.id,
      gradeLevelId: grade.id,
      name: 'ASM 1A',
    });
    const classB = await createClassGroup(client, adminA.id, {
      academicYearId: year.id,
      gradeLevelId: grade.id,
      name: 'ASM 1B',
    });
    const subject = await isolationSubject(client, adminA.id, 'ENG');
    const offeringA = await createClassSubjectOffering(client, adminA.id, {
      classGroupId: classA.id,
      subjectId: subject.id,
    });
    const offeringB = await createClassSubjectOffering(client, adminA.id, {
      classGroupId: classB.id,
      subjectId: subject.id,
    });
    const staff = await createStaffProfile(client, adminA.id, {
      givenName: 'Ada',
      familyName: 'Teach',
      accountId: teacherA.id,
    });
    const formStaff = await createStaffProfile(client, adminA.id, {
      givenName: 'Bola',
      familyName: 'Form',
      accountId: formOnly.id,
    });
    await createTeachingAssignment(client, adminA.id, {
      staffProfileId: staff.id,
      classSubjectOfferingId: offeringA.id,
      startsOn: '2026-09-01',
    });
    await createFormTeacherAssignment(client, adminA.id, {
      staffProfileId: formStaff.id,
      classGroupId: classA.id,
      startsOn: '2026-09-01',
    });
    const pupil = await createStudentDirect(client, adminA.id, {
      academicYearId: year.id,
      classGroupId: classA.id,
      givenName: 'Chika',
      familyName: 'Score',
      dateOfBirth: '2015-04-12',
      guardian: {
        givenName: 'Guard',
        familyName: 'Score',
        relationship: 'mother',
        email: 'guard.asm@example.test',
      },
    });
    const other = await createStudentDirect(client, adminA.id, {
      academicYearId: year.id,
      classGroupId: classB.id,
      givenName: 'Ife',
      familyName: 'Other',
      dateOfBirth: '2015-05-01',
      guardian: {
        givenName: 'Guard',
        familyName: 'Other',
        relationship: 'father',
        email: 'guard.asm.b@example.test',
      },
    });
    return { year, term, classA, offeringA, offeringB, staff, pupil, other };
  });

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        createAssessment(client, formOnly.id, {
          classSubjectOfferingId: ctx.offeringA.id,
          academicTermId: ctx.term.id,
          title: 'Denied',
          assessmentType: 'test',
          maxScore: 40,
          status: 'open',
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'ASSESSMENT_SCOPE_REQUIRED',
  );

  const assessment = await env.connections.withTenantClient(schoolA, (client) =>
    createAssessment(client, teacherA.id, {
      classSubjectOfferingId: ctx.offeringA.id,
      academicTermId: ctx.term.id,
      title: 'Mid-term',
      assessmentType: 'test',
      maxScore: 40,
      status: 'open',
    }),
  );

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        createAssessment(client, teacherA.id, {
          classSubjectOfferingId: ctx.offeringB.id,
          academicTermId: ctx.term.id,
          title: 'Other class',
          assessmentType: 'test',
          maxScore: 40,
          status: 'open',
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'ASSESSMENT_SCOPE_REQUIRED',
  );

  const book = await env.connections.withTenantClient(schoolA, (client) =>
    getAssessmentScorebook(client, teacherA.id, assessment.id),
  );
  assert.equal(book.pupils.length, 1);
  assert.equal(book.pupils[0]?.score, null);
  assert.equal(book.missing, 1);

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        saveAssessmentScores(client, teacherA.id, assessment.id, [
          { studentId: ctx.pupil.student.id, score: 50 },
        ]),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'ASSESSMENT_SCORE_RANGE',
  );
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        saveAssessmentScores(client, teacherA.id, assessment.id, [
          { studentId: ctx.pupil.student.id, score: -1 },
        ]),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'ASSESSMENT_SCORE_RANGE',
  );
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        saveAssessmentScores(client, teacherA.id, assessment.id, [
          { studentId: ctx.other.student.id, score: 10 },
        ]),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'ASSESSMENT_NOT_ENROLLED',
  );
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        saveAssessmentScores(client, teacherA.id, assessment.id, [
          { studentId: ctx.pupil.student.id, score: 10 },
          { studentId: ctx.other.student.id, score: 10 },
        ]),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'ASSESSMENT_NOT_ENROLLED',
  );
  const stillMissing = await env.connections.withTenantClient(schoolA, (client) =>
    getAssessmentScorebook(client, teacherA.id, assessment.id),
  );
  assert.equal(stillMissing.pupils[0]?.score, null);
  assert.equal(stillMissing.missing, 1);

  await env.connections.withTenantClient(schoolA, async (client) => {
    const year2 = await createAcademicYearRecord(client, adminA.id, {
      name: '2027/2028',
      startsOn: '2027-09-01',
      endsOn: '2028-07-31',
    });
    const term2 = await createAcademicTerm(client, adminA.id, {
      academicYearId: year2.id,
      name: 'Term 1',
      startsOn: '2027-09-01',
      endsOn: '2027-12-15',
      sequenceNo: 1,
    });
    await assert.rejects(
      () =>
        createAssessment(client, teacherA.id, {
          classSubjectOfferingId: ctx.offeringA.id,
          academicTermId: term2.id,
          title: 'Wrong year',
          assessmentType: 'test',
          maxScore: 40,
          status: 'open',
        }),
      (err: unknown) =>
        err instanceof TenantAccessError && err.code === 'ASSESSMENT_PERIOD_MISMATCH',
    );
  });

  await env.connections.withTenantClient(schoolA, (client) =>
    updateStaffProfile(client, ctx.staff.id, { employmentStatus: 'suspended' }),
  );
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        getAssessmentScorebook(client, teacherA.id, assessment.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'ASSESSMENT_SCOPE_REQUIRED',
  );
  await env.connections.withTenantClient(schoolA, (client) =>
    updateStaffProfile(client, ctx.staff.id, { employmentStatus: 'active' }),
  );

  const saved = await env.connections.withTenantClient(schoolA, (client) =>
    saveAssessmentScores(client, teacherA.id, assessment.id, [
      { studentId: ctx.pupil.student.id, score: 28 },
    ]),
  );
  assert.equal(saved.pupils[0]?.score, 28);
  assert.equal(saved.missing, 0);
  const corrected = await env.connections.withTenantClient(schoolA, (client) =>
    saveAssessmentScores(client, teacherA.id, assessment.id, [
      { studentId: ctx.pupil.student.id, score: 31 },
    ]),
  );
  assert.equal(corrected.pupils[0]?.score, 31);

  const teaching = await env.connections.withTenantClient(schoolA, async (client) => {
    const list = await client.query(
      `SELECT id FROM teaching_assignments WHERE staff_profile_id = $1`,
      [ctx.staff.id],
    );
    return String(list.rows[0].id);
  });
  await env.connections.withTenantClient(schoolA, (client) =>
    updateTeachingAssignment(client, adminA.id, teaching, {
      status: 'ended',
      endsOn: '2026-10-01',
    }),
  );
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        getAssessmentScorebook(client, teacherA.id, assessment.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'ASSESSMENT_SCOPE_REQUIRED',
  );
  const intact = await env.connections.withTenantClient(schoolA, (client) =>
    getAssessmentScorebook(client, adminA.id, assessment.id),
  );
  assert.equal(intact.pupils[0]?.score, 31);

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolB, (client) =>
        getAssessmentScorebook(client, adminA.id, assessment.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'ASSESSMENT_NOT_FOUND',
  );
});

test('REP-01: snapshots freeze scores and stay school-local', async () => {
  const schoolA = await env.provisioner.provision({
    displayName: 'Result School A',
    slug: 'test-rep-a',
    primaryHost: 'rep-a.test.localhost',
  });
  const schoolB = await env.provisioner.provision({
    displayName: 'Result School B',
    slug: 'test-rep-b',
    primaryHost: 'rep-b.test.localhost',
  });
  const password = 'Rep-School-99!';
  const adminA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: 'admin.rep@example.test',
      password,
      displayName: 'Admin A',
    }),
  );
  const teacherA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: 'teacher.rep@example.test',
      password,
      displayName: 'Teacher A',
      roleId: 'teacher',
    }),
  );
  const formOnly = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: 'form.rep@example.test',
      password,
      displayName: 'Form Only',
      roleId: 'teacher',
    }),
  );
  await env.connections.withTenantClient(schoolB, (client) =>
    createSchoolAccount(client, {
      email: 'admin.rep@example.test',
      password,
      displayName: 'Admin B',
    }),
  );

  const ctx = await env.connections.withTenantClient(schoolA, async (client) => {
    const year = await createAcademicYearRecord(client, adminA.id, {
      name: '2026/2027',
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
    });
    const term = await createAcademicTerm(client, adminA.id, {
      academicYearId: year.id,
      name: 'Term 1',
      startsOn: '2026-09-01',
      endsOn: '2026-12-15',
      sequenceNo: 1,
    });
    const grade = await isolationGrade(client, adminA.id, 'REP');
    const classA = await createClassGroup(client, adminA.id, {
      academicYearId: year.id,
      gradeLevelId: grade.id,
      name: 'REP 1A',
    });
    const subject = await isolationSubject(client, adminA.id, 'ENG');
    const offering = await createClassSubjectOffering(client, adminA.id, {
      classGroupId: classA.id,
      subjectId: subject.id,
    });
    const staff = await createStaffProfile(client, adminA.id, {
      givenName: 'Ada',
      familyName: 'Teach',
      accountId: teacherA.id,
    });
    const formStaff = await createStaffProfile(client, adminA.id, {
      givenName: 'Bola',
      familyName: 'Form',
      accountId: formOnly.id,
    });
    await createTeachingAssignment(client, adminA.id, {
      staffProfileId: staff.id,
      classSubjectOfferingId: offering.id,
      startsOn: '2026-09-01',
    });
    await createFormTeacherAssignment(client, adminA.id, {
      staffProfileId: formStaff.id,
      classGroupId: classA.id,
      startsOn: '2026-09-01',
    });
    const pupil = await createStudentDirect(client, adminA.id, {
      academicYearId: year.id,
      classGroupId: classA.id,
      givenName: 'Chika',
      familyName: 'Result',
      dateOfBirth: '2015-04-12',
      guardian: {
        givenName: 'Guard',
        familyName: 'Result',
        relationship: 'mother',
        email: 'guard.rep@example.test',
      },
    });
    const assessment = await createAssessment(client, teacherA.id, {
      classSubjectOfferingId: offering.id,
      academicTermId: term.id,
      title: 'Mid-term',
      assessmentType: 'test',
      maxScore: 40,
      status: 'open',
    });
    return { year, term, offering, pupil, assessment, staff };
  });

  const incomplete = await env.connections.withTenantClient(schoolA, (client) =>
    generateResultDrafts(client, teacherA.id, {
      classSubjectOfferingId: ctx.offering.id,
      academicTermId: ctx.term.id,
    }),
  );
  assert.equal(incomplete[0]?.completeness, 'incomplete');
  assert.equal(incomplete[0]?.payload.assessments[0]?.missing, true);
  assert.equal(incomplete[0]?.payload.termTotal, null);
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        finalizeResultSnapshot(client, adminA.id, incomplete[0]!.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'RESULT_INCOMPLETE',
  );

  await env.connections.withTenantClient(schoolA, (client) =>
    saveAssessmentScores(client, teacherA.id, ctx.assessment.id, [
      { studentId: ctx.pupil.student.id, score: 0 },
    ]),
  );
  const zeroDraft = await env.connections.withTenantClient(schoolA, (client) =>
    generateResultDrafts(client, teacherA.id, {
      classSubjectOfferingId: ctx.offering.id,
      academicTermId: ctx.term.id,
    }),
  );
  assert.equal(zeroDraft[0]?.payload.assessments[0]?.score, 0);
  assert.equal(zeroDraft[0]?.payload.assessments[0]?.missing, false);
  assert.equal(zeroDraft[0]?.completeness, 'complete');

  await env.connections.withTenantClient(schoolA, (client) =>
    saveAssessmentScores(client, teacherA.id, ctx.assessment.id, [
      { studentId: ctx.pupil.student.id, score: 28 },
    ]),
  );
  const drafts = await env.connections.withTenantClient(schoolA, (client) =>
    generateResultDrafts(client, adminA.id, {
      classSubjectOfferingId: ctx.offering.id,
      academicTermId: ctx.term.id,
    }),
  );
  assert.equal(drafts[0]?.payload.assessments[0]?.score, 28);

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        generateResultDrafts(client, formOnly.id, {
          classSubjectOfferingId: ctx.offering.id,
          academicTermId: ctx.term.id,
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'ASSESSMENT_SCOPE_REQUIRED',
  );
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        finalizeResultSnapshot(client, teacherA.id, drafts[0]!.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'RESULT_APPROVE_REQUIRED',
  );

  const finalized = await env.connections.withTenantClient(schoolA, (client) =>
    finalizeResultSnapshot(client, adminA.id, drafts[0]!.id),
  );
  assert.equal(finalized.status, 'finalized');
  const published = await env.connections.withTenantClient(schoolA, (client) =>
    publishResultSnapshot(client, adminA.id, finalized.id),
  );
  assert.equal(published.status, 'published');
  assert.equal(published.payload.aggregatesAvailable, false);

  await env.connections.withTenantClient(schoolA, (client) =>
    saveAssessmentScores(client, teacherA.id, ctx.assessment.id, [
      { studentId: ctx.pupil.student.id, score: 31 },
    ]),
  );
  const frozen = await env.connections.withTenantClient(schoolA, (client) =>
    getResultSnapshot(client, adminA.id, published.id),
  );
  assert.equal(frozen.payload.assessments[0]?.score, 28);
  assert.equal(frozen.status, 'published');

  const corrected = await env.connections.withTenantClient(schoolA, (client) =>
    supersedeResultSnapshot(client, adminA.id, published.id, 'Corrected after remarking'),
  );
  assert.equal(corrected.status, 'draft');
  assert.equal(corrected.payload.assessments[0]?.score, 31);
  const prior = await env.connections.withTenantClient(schoolA, (client) =>
    getResultSnapshot(client, adminA.id, published.id),
  );
  assert.equal(prior.status, 'superseded');
  assert.equal(prior.payload.assessments[0]?.score, 28);
  const history = await env.connections.withTenantClient(schoolA, (client) =>
    listResultHistory(client, adminA.id, corrected.id),
  );
  assert.equal(history.length, 2);

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolB, (client) =>
        getResultSnapshot(client, adminA.id, published.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'RESULT_NOT_FOUND',
  );
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        previewOfferingTermResults(client, teacherA.id, ctx.offering.id, ctx.year.id),
      ),
    (err: unknown) =>
      err instanceof TenantAccessError &&
      (err.code === 'RESULT_PERIOD_MISMATCH' || err.code === 'TERM_NOT_FOUND'),
  );
});

test('FEE-01: invoices freeze prices; payments isolate; over-allocation rejected', async () => {
  const schoolA = await env.provisioner.provision({
    displayName: 'Fee School A',
    slug: 'test-fee-a',
    primaryHost: 'fee-a.test.localhost',
  });
  const schoolB = await env.provisioner.provision({
    displayName: 'Fee School B',
    slug: 'test-fee-b',
    primaryHost: 'fee-b.test.localhost',
  });
  const password = 'Fee-School-99!';
  const adminA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: 'admin.fee@example.test',
      password,
      displayName: 'Admin A',
    }),
  );
  const teacherA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: 'teacher.fee@example.test',
      password,
      displayName: 'Teacher A',
      roleId: 'teacher',
    }),
  );
  const bursarA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: 'bursar.fee@example.test',
      password,
      displayName: 'Bursar A',
      roleId: 'bursar',
    }),
  );
  const adminB = await env.connections.withTenantClient(schoolB, (client) =>
    createSchoolAccount(client, {
      email: 'admin.fee@example.test',
      password,
      displayName: 'Admin B',
    }),
  );

  const ctx = await env.connections.withTenantClient(schoolA, async (client) => {
    const year = await createAcademicYearRecord(client, adminA.id, {
      name: 'FEE-AY',
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
    });
    const term = await createAcademicTerm(client, adminA.id, {
      academicYearId: year.id,
      name: 'Term 1',
      startsOn: '2026-09-01',
      endsOn: '2026-12-15',
      sequenceNo: 1,
    });
    const grade = await isolationGrade(client, adminA.id, 'FEE');
    const klass = await createClassGroup(client, adminA.id, {
      academicYearId: year.id,
      gradeLevelId: grade.id,
      name: 'FEE 1A',
    });
    const { student } = await createStudentDirect(client, adminA.id, {
      academicYearId: year.id,
      classGroupId: klass.id,
      givenName: 'Bola',
      familyName: 'Fee',
      dateOfBirth: '2014-03-02',
      guardian: {
        givenName: 'G',
        familyName: 'Fee',
        relationship: 'mother',
        email: `g.fee.${Date.now()}@example.test`,
      },
    });
    return { year, term, klass, student };
  });

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        createFeeSchedule(client, teacherA.id, {
          name: 'Term fees',
          academicYearId: ctx.year.id,
          academicTermId: ctx.term.id,
          classGroupId: ctx.klass.id,
          dueOn: '2026-10-31',
          items: [
            { code: 'TUITION', description: 'Tuition', quantity: 1, unitPriceKobo: 10_000_00 },
          ],
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'FEE_FINANCE_REQUIRED',
  );

  const schedule = await env.connections.withTenantClient(schoolA, (client) =>
    createFeeSchedule(client, bursarA.id, {
      name: 'Term fees',
      academicYearId: ctx.year.id,
      academicTermId: ctx.term.id,
      classGroupId: ctx.klass.id,
      dueOn: '2026-10-31',
      items: [{ code: 'TUITION', description: 'Tuition', quantity: 1, unitPriceKobo: 10_000_00 }],
    }),
  );
  await env.connections.withTenantClient(schoolA, (client) =>
    setFeeScheduleStatus(client, bursarA.id, schedule.id, 'active'),
  );
  const issued = await env.connections.withTenantClient(schoolA, (client) =>
    generateInvoices(client, bursarA.id, { feeScheduleId: schedule.id }),
  );
  assert.equal(issued.invoices.length, 1);
  assert.equal(issued.invoices[0]?.totalKobo, 10_000_00);
  const invoiceId = issued.invoices[0]!.id;

  const again = await env.connections.withTenantClient(schoolA, (client) =>
    generateInvoices(client, bursarA.id, { feeScheduleId: schedule.id }),
  );
  assert.equal(again.invoices.length, 0);
  assert.equal(again.outcomes[0]?.status, 'skipped_duplicate');

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        updateFeeSchedule(client, bursarA.id, schedule.id, {
          items: [{ code: 'TUITION', description: 'Tuition', quantity: 1, unitPriceKobo: 1 }],
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'FEE_IN_USE',
  );
  const frozen = await env.connections.withTenantClient(schoolA, (client) =>
    getInvoice(client, bursarA.id, invoiceId),
  );
  assert.equal(frozen.totalKobo, 10_000_00);

  const partial = await env.connections.withTenantClient(schoolA, (client) =>
    recordManualPayment(client, bursarA.id, {
      studentId: ctx.student.id,
      amountKobo: 4_000_00,
      method: 'cash',
      paidOn: '2026-10-26',
      idempotencyKey: 'pay-partial-1',
      allocations: [{ invoiceId, amountKobo: 4_000_00 }],
    }),
  );
  assert.equal(partial.receipt?.receiptNumber.startsWith('RCP-'), true);
  const replay = await env.connections.withTenantClient(schoolA, (client) =>
    recordManualPayment(client, bursarA.id, {
      studentId: ctx.student.id,
      amountKobo: 4_000_00,
      method: 'cash',
      paidOn: '2026-10-26',
      idempotencyKey: 'pay-partial-1',
      allocations: [{ invoiceId, amountKobo: 4_000_00 }],
    }),
  );
  assert.equal(replay.id, partial.id);

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        recordManualPayment(client, bursarA.id, {
          studentId: ctx.student.id,
          amountKobo: 7_000_00,
          method: 'cash',
          paidOn: '2026-10-26',
          idempotencyKey: 'pay-over',
          allocations: [{ invoiceId, amountKobo: 7_000_00 }],
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'PAYMENT_OVER_ALLOCATION',
  );

  const afterPartial = await env.connections.withTenantClient(schoolA, (client) =>
    getInvoice(client, bursarA.id, invoiceId),
  );
  assert.equal(afterPartial.settlement, 'partial');
  assert.equal(afterPartial.outstandingKobo, 6_000_00);

  await env.connections.withTenantClient(schoolA, (client) =>
    recordManualPayment(client, bursarA.id, {
      studentId: ctx.student.id,
      amountKobo: 6_000_00,
      method: 'bank_transfer',
      paidOn: '2026-10-27',
      idempotencyKey: 'pay-rest',
      allocations: [{ invoiceId, amountKobo: 6_000_00 }],
    }),
  );
  const paid = await env.connections.withTenantClient(schoolA, (client) =>
    getInvoice(client, bursarA.id, invoiceId),
  );
  assert.equal(paid.settlement, 'paid');

  await env.connections.withTenantClient(schoolA, (client) =>
    reversePayment(client, bursarA.id, partial.id, 'Posted to the wrong invoice'),
  );
  const reversed = await env.connections.withTenantClient(schoolA, (client) =>
    getInvoice(client, adminA.id, invoiceId),
  );
  assert.equal(reversed.allocatedKobo, 6_000_00);
  assert.equal(reversed.settlement, 'partial');

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolB, (client) =>
        getInvoice(client, adminB.id, invoiceId),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'INVOICE_NOT_FOUND',
  );
});

test('HR-01/PAYR-01: staff directory and draft payroll isolate; OD-40 blocks paid status', async () => {
  const schoolA = await env.provisioner.provision({
    displayName: 'HR School A',
    slug: 'test-hr-a',
    primaryHost: 'hr-a.test.localhost',
  });
  const schoolB = await env.provisioner.provision({
    displayName: 'HR School B',
    slug: 'test-hr-b',
    primaryHost: 'hr-b.test.localhost',
  });
  const password = 'Hr-School-99!';
  const adminA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: 'admin.hr@example.test',
      password,
      displayName: 'Admin A',
    }),
  );
  const teacherA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: 'teacher.hr@example.test',
      password,
      displayName: 'Teacher A',
      roleId: 'teacher',
    }),
  );
  const adminB = await env.connections.withTenantClient(schoolB, (client) =>
    createSchoolAccount(client, {
      email: 'admin.hr@example.test',
      password,
      displayName: 'Admin B',
    }),
  );

  const ctx = await env.connections.withTenantClient(schoolA, async (client) => {
    const year = await createAcademicYearRecord(client, adminA.id, {
      name: 'HR-AY',
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
    });
    const grade = await isolationGrade(client, adminA.id, 'HR');
    const klass = await createClassGroup(client, adminA.id, {
      academicYearId: year.id,
      gradeLevelId: grade.id,
      name: 'HR 1A',
    });
    const paidStaff = await createStaffProfile(client, adminA.id, {
      givenName: 'Ada',
      familyName: 'Payroll',
      jobTitle: 'Teacher',
      department: 'Science',
      startedOn: '2026-01-01',
      accountId: teacherA.id,
    });
    const inactiveStaff = await createStaffProfile(client, adminA.id, {
      givenName: 'Bola',
      familyName: 'Inactive',
      startedOn: '2026-01-01',
    });
    await createFormTeacherAssignment(client, adminA.id, {
      staffProfileId: paidStaff.id,
      classGroupId: klass.id,
      startsOn: '2026-09-01',
    });
    return { paidStaff, inactiveStaff };
  });

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        createStaffProfile(client, adminA.id, {
          givenName: 'X',
          familyName: 'Y',
          startedOn: '2026-10-01',
          endedOn: '2026-09-01',
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'STAFF_DATES_INVALID',
  );

  await env.connections.withTenantClient(schoolA, (client) =>
    updateStaffProfile(
      client,
      ctx.paidStaff.id,
      { familyName: 'Updated', department: 'Maths' },
      adminA.id,
    ),
  );
  const updated = await env.connections.withTenantClient(schoolA, (client) =>
    getStaffProfile(client, ctx.paidStaff.id),
  );
  assert.equal(updated?.familyName, 'Updated');
  assert.equal(updated?.department, 'Maths');

  await env.connections.withTenantClient(schoolA, async (client) => {
    await assert.rejects(
      () =>
        client.query(
          `INSERT INTO staff_profiles (id, staff_number, given_name, family_name, employment_status)
           VALUES ($1,$2,'Dup','Staff','active')`,
          ['11111111-1111-4111-8111-111111111199', ctx.paidStaff.staffNumber],
        ),
      (err: unknown) => (err as { code?: string }).code === '23505',
    );
  });

  await env.connections.withTenantClient(schoolA, (client) =>
    replaceStaffPayItems(client, adminA.id, ctx.paidStaff.id, [
      { kind: 'earning', code: 'BASIC', description: 'Basic pay', amountKobo: 200_000_00 },
      { kind: 'deduction', code: 'RENT', description: 'Rent', amountKobo: 20_000_00 },
    ]),
  );
  await env.connections.withTenantClient(schoolA, (client) =>
    replaceStaffPayItems(client, adminA.id, ctx.inactiveStaff.id, [
      { kind: 'earning', code: 'BASIC', description: 'Basic pay', amountKobo: 150_000_00 },
    ]),
  );
  await env.connections.withTenantClient(schoolA, (client) =>
    updateStaffProfile(client, ctx.inactiveStaff.id, { employmentStatus: 'inactive' }, adminA.id),
  );
  const stillAssigned = await env.connections.withTenantClient(schoolA, (client) =>
    listFormTeacherAssignments(client),
  );
  assert.equal(
    stillAssigned.some((row) => row.staffProfileId === ctx.paidStaff.id),
    true,
  );

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        listStaffPayItems(client, teacherA.id, ctx.paidStaff.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'PAYROLL_ADMIN_REQUIRED',
  );
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        replaceStaffPayItems(client, adminA.id, '11111111-1111-4111-8111-111111111180', [
          { kind: 'earning', code: 'BASIC', description: 'Basic', amountKobo: 1 },
        ]),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'STAFF_NOT_FOUND',
  );

  const period = await env.connections.withTenantClient(schoolA, (client) =>
    createPayPeriod(client, adminA.id, {
      name: 'October 2026',
      startsOn: '2026-10-01',
      endsOn: '2026-10-31',
    }),
  );
  const draft = await env.connections.withTenantClient(schoolA, (client) =>
    createDraftPayrollRun(client, adminA.id, period.id),
  );
  const again = await env.connections.withTenantClient(schoolA, (client) =>
    createDraftPayrollRun(client, adminA.id, period.id),
  );
  assert.equal(again.id, draft.id);

  const calculated = await env.connections.withTenantClient(schoolA, (client) =>
    calculateDraftPayrollRun(client, adminA.id, draft.id),
  );
  const expectedPaye = computeMonthlyPayeKobo(200_000_00);
  assert.equal(calculated.status, 'draft');
  assert.equal(calculated.grossKobo, 200_000_00);
  assert.equal(calculated.deductionKobo, 20_000_00 + expectedPaye);
  assert.equal(calculated.netKobo, 180_000_00 - expectedPaye);
  assert.equal(calculated.lines.some((line) => line.code === 'PAYE'), true);
  assert.equal(
    calculated.lines.some((line) => line.staffId === ctx.inactiveStaff.id),
    false,
  );
  assert.equal(
    calculated.lines.reduce(
      (sum, line) => sum + (line.kind === 'earning' ? line.amountKobo : -line.amountKobo),
      0,
    ),
    calculated.netKobo,
  );

  await env.connections.withTenantClient(schoolA, async (client) => {
    await client.query('BEGIN');
    try {
      await client.query(`DELETE FROM payroll_lines WHERE payroll_run_id = $1`, [draft.id]);
      await client.query(
        `INSERT INTO payroll_lines (id, payroll_run_id, staff_id, kind, code, description, amount_kobo)
         VALUES ($1,$2,$3,'earning','X','X',0)`,
        ['11111111-1111-4111-8111-111111111181', draft.id, ctx.paidStaff.id],
      );
      throw new Error('expected check constraint');
    } catch (err) {
      await client.query('ROLLBACK');
      if ((err as { code?: string }).code !== '23514') throw err;
    }
  });
  const afterFail = await env.connections.withTenantClient(schoolA, (client) =>
    getPayrollRun(client, adminA.id, draft.id),
  );
  assert.equal(afterFail.run.netKobo, 180_000_00 - expectedPaye);
  assert.equal(afterFail.run.lines.length, 3);
  assert.equal(afterFail.run.status, 'draft');

  await env.connections.withTenantClient(schoolA, (client) =>
    replaceStaffPayItems(client, adminA.id, ctx.paidStaff.id, [
      { kind: 'earning', code: 'BASIC', description: 'Basic pay', amountKobo: 300_000_00 },
    ]),
  );
  const historical = await env.connections.withTenantClient(schoolA, (client) =>
    getPayrollRun(client, adminA.id, draft.id),
  );
  assert.equal(historical.run.netKobo, 180_000_00 - expectedPaye);
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolB, (client) =>
        getPayrollRun(client, adminB.id, draft.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'PAYROLL_NOT_FOUND',
  );
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolB, (client) =>
        getStaffProfile(client, ctx.paidStaff.id).then((row) => {
          if (!row) throw new TenantAccessError('STAFF_NOT_FOUND', 'staff not found');
          return row;
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'STAFF_NOT_FOUND',
  );

  const listed = await env.connections.withTenantClient(schoolA, (client) =>
    listStaffProfiles(client, 'Updated'),
  );
  assert.equal(
    listed.some((row) => row.id === ctx.paidStaff.id),
    true,
  );
});

test('COM-01/POR-01: announcements and portal links stay school-local', async () => {
  const schoolA = await env.provisioner.provision({
    displayName: 'Portal School A',
    slug: 'test-por-a',
    primaryHost: 'por-a.test.localhost',
  });
  const schoolB = await env.provisioner.provision({
    displayName: 'Portal School B',
    slug: 'test-por-b',
    primaryHost: 'por-b.test.localhost',
  });
  const password = 'Portal-School-99!';
  const adminA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: 'admin.portal@example.test',
      password,
      displayName: 'Admin A',
    }),
  );
  const teacherA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: 'teacher.portal@example.test',
      password,
      displayName: 'Teacher A',
      roleId: 'teacher',
    }),
  );
  const bursarA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: 'bursar.portal@example.test',
      password,
      displayName: 'Bursar A',
      roleId: 'bursar',
    }),
  );
  const adminB = await env.connections.withTenantClient(schoolB, (client) =>
    createSchoolAccount(client, {
      email: 'admin.portal@example.test',
      password,
      displayName: 'Admin B',
    }),
  );

  const ctx = await env.connections.withTenantClient(schoolA, async (client) => {
    const year = await createAcademicYearRecord(client, adminA.id, {
      name: 'POR-AY',
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
    });
    const term = await createAcademicTerm(client, adminA.id, {
      academicYearId: year.id,
      name: 'Term 1',
      startsOn: '2026-09-01',
      endsOn: '2026-12-15',
      sequenceNo: 1,
    });
    const grade = await isolationGrade(client, adminA.id, 'POR');
    const klass = await createClassGroup(client, adminA.id, {
      academicYearId: year.id,
      gradeLevelId: grade.id,
      name: 'POR 1A',
    });
    const otherClass = await createClassGroup(client, adminA.id, {
      academicYearId: year.id,
      gradeLevelId: grade.id,
      name: 'POR 1B',
    });
    const subject = await isolationSubject(client, adminA.id, 'POR');
    const offering = await createClassSubjectOffering(client, adminA.id, {
      classGroupId: klass.id,
      subjectId: subject.id,
    });
    const linked = await createStudentDirect(client, adminA.id, {
      academicYearId: year.id,
      classGroupId: klass.id,
      givenName: 'Ada',
      familyName: 'Linked',
      dateOfBirth: '2014-01-02',
      guardian: {
        givenName: 'Ifeoma',
        familyName: 'Linked',
        relationship: 'mother',
        email: 'ifeoma.linked@example.test',
      },
    });
    const unrelated = await createStudentDirect(client, adminA.id, {
      academicYearId: year.id,
      classGroupId: otherClass.id,
      givenName: 'Bola',
      familyName: 'Other',
      dateOfBirth: '2014-05-05',
      guardian: {
        givenName: 'Chidi',
        familyName: 'Other',
        relationship: 'father',
        email: 'chidi.other@example.test',
      },
    });
    const staff = await createStaffProfile(client, adminA.id, {
      givenName: 'Tunde',
      familyName: 'Teacher',
      jobTitle: 'Teacher',
      startedOn: '2026-01-01',
      accountId: teacherA.id,
    });
    await createFormTeacherAssignment(client, adminA.id, {
      staffProfileId: staff.id,
      classGroupId: klass.id,
      startsOn: '2026-09-01',
    });
    const schedule = await createFeeSchedule(client, bursarA.id, {
      name: 'Portal fees',
      academicYearId: year.id,
      academicTermId: term.id,
      classGroupId: klass.id,
      dueOn: '2026-10-31',
      items: [{ code: 'TUITION', description: 'Tuition', quantity: 1, unitPriceKobo: 15000000 }],
    });
    await setFeeScheduleStatus(client, bursarA.id, schedule.id, 'active');
    await generateInvoices(client, bursarA.id, { feeScheduleId: schedule.id });
    const linkedGuardians = await listGuardianLinks(client, linked.student.id);
    const otherGuardians = await listGuardianLinks(client, unrelated.student.id);
    const enrolments = await listEnrolments(client, linked.student.id);
    await client.query(
      `INSERT INTO result_snapshots (
         id, student_id, enrolment_id, class_group_id, class_subject_offering_id,
         academic_year_id, academic_term_id, version_no, status, policy_id, completeness,
         missing_count, entered_count, assessment_count, payload, generated_by
       ) VALUES
       ($1,$2,$3,$4,$5,$6,$7,1,'draft','myskolos.snapshot.v1','incomplete',0,0,0,'{}'::jsonb,$8),
       ($9,$2,$3,$4,$5,$6,$7,2,'published','myskolos.snapshot.v1','incomplete',0,0,0,
        '{"enrolment":{"className":"POR 1A"},"offering":{"subjectName":"English"}}'::jsonb,$8)`,
      [
        newId(),
        linked.student.id,
        enrolments[0]!.id,
        klass.id,
        offering.id,
        year.id,
        term.id,
        adminA.id,
        newId(),
      ],
    );
    await client.query(
      `UPDATE result_snapshots SET published_at = now()
       WHERE student_id = $1 AND status = 'published'`,
      [linked.student.id],
    );
    return {
      klass,
      linked: linked.student,
      unrelated: unrelated.student,
      guardianId: linkedGuardians[0]!.guardianId,
      otherGuardianId: otherGuardians[0]!.guardianId,
    };
  });

  const classB = await env.connections.withTenantClient(schoolB, async (client) => {
    const year = await createAcademicYearRecord(client, adminB.id, {
      name: 'POR-B-AY',
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
    });
    const grade = await isolationGrade(client, adminB.id, 'PORB');
    return createClassGroup(client, adminB.id, {
      academicYearId: year.id,
      gradeLevelId: grade.id,
      name: 'POR B1',
    });
  });

  const draft = await env.connections.withTenantClient(schoolA, (client) =>
    createAnnouncementDraft(client, adminA.id, {
      title: 'Hidden draft',
      body: 'Recipients must not see this draft.',
      audienceType: 'school',
    }),
  );
  const schoolWide = await env.connections.withTenantClient(schoolA, (client) =>
    createAnnouncementDraft(client, adminA.id, {
      title: 'Whole school notice',
      body: 'Visible after publish.',
      audienceType: 'school',
    }),
  );
  const staffOnly = await env.connections.withTenantClient(schoolA, (client) =>
    createAnnouncementDraft(client, adminA.id, {
      title: 'Staff briefing',
      body: 'Staff only.',
      audienceType: 'staff',
    }),
  );
  const studentOnly = await env.connections.withTenantClient(schoolA, (client) =>
    createAnnouncementDraft(client, adminA.id, {
      title: 'Student briefing',
      body: 'Students only.',
      audienceType: 'students',
    }),
  );
  const guardianOnly = await env.connections.withTenantClient(schoolA, (client) =>
    createAnnouncementDraft(client, adminA.id, {
      title: 'Guardian briefing',
      body: 'Guardians only.',
      audienceType: 'guardians',
    }),
  );
  const classScoped = await env.connections.withTenantClient(schoolA, (client) =>
    createAnnouncementDraft(client, adminA.id, {
      title: 'Class note',
      body: 'Class POR 1A only.',
      audienceType: 'class',
      classGroupId: ctx.klass.id,
    }),
  );

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        createAnnouncementDraft(client, teacherA.id, {
          title: 'Teacher draft',
          body: 'Must fail.',
          audienceType: 'school',
        }),
      ),
    (err: unknown) =>
      err instanceof TenantAccessError && err.code === 'ANNOUNCEMENT_ADMIN_REQUIRED',
  );
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        createAnnouncementDraft(client, adminA.id, {
          title: 'Foreign class',
          body: 'Must fail.',
          audienceType: 'class',
          classGroupId: classB.id,
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'CLASS_NOT_FOUND',
  );

  await env.connections.withTenantClient(schoolA, async (client) => {
    await publishAnnouncement(client, adminA.id, schoolWide.id);
    await publishAnnouncement(client, adminA.id, staffOnly.id);
    await publishAnnouncement(client, adminA.id, studentOnly.id);
    await publishAnnouncement(client, adminA.id, guardianOnly.id);
    await publishAnnouncement(client, adminA.id, classScoped.id);
  });

  const guardianAccess = await env.connections.withTenantClient(schoolA, (client) =>
    provisionGuardianPortalAccess(client, adminA.id, {
      guardianId: ctx.guardianId,
      email: 'guardian.portal@example.test',
      password,
      displayName: 'Guardian Portal',
    }),
  );
  const studentAccess = await env.connections.withTenantClient(schoolA, (client) =>
    provisionStudentPortalAccess(client, adminA.id, {
      studentId: ctx.linked.id,
      email: 'student.portal@example.test',
      password,
      displayName: 'Student Portal',
    }),
  );
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        provisionGuardianPortalAccess(client, adminA.id, {
          guardianId: ctx.guardianId,
          email: 'guardian2.portal@example.test',
          password,
          displayName: 'Again',
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'PORTAL_ALREADY_LINKED',
  );
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        provisionGuardianPortalAccess(client, teacherA.id, {
          guardianId: ctx.otherGuardianId,
          email: 'teacher.link@example.test',
          password,
          displayName: 'Teacher',
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'PORTAL_ADMIN_REQUIRED',
  );

  const teacherSeen = await env.connections.withTenantClient(schoolA, (client) =>
    listAnnouncements(client, teacherA.id),
  );
  assert.equal(
    teacherSeen.some((row) => row.id === draft.id),
    false,
  );
  assert.equal(
    teacherSeen.some((row) => row.id === staffOnly.id),
    true,
  );
  assert.equal(
    teacherSeen.some((row) => row.id === guardianOnly.id),
    false,
  );
  assert.equal(
    teacherSeen.some((row) => row.id === schoolWide.id),
    true,
  );

  const guardianSeen = await env.connections.withTenantClient(schoolA, (client) =>
    listAnnouncements(client, guardianAccess.accountId),
  );
  assert.equal(
    guardianSeen.some((row) => row.id === draft.id),
    false,
  );
  assert.equal(
    guardianSeen.some((row) => row.id === guardianOnly.id),
    true,
  );
  assert.equal(
    guardianSeen.some((row) => row.id === staffOnly.id),
    false,
  );
  assert.equal(
    guardianSeen.some((row) => row.id === studentOnly.id),
    false,
  );
  assert.equal(
    guardianSeen.some((row) => row.id === classScoped.id),
    true,
  );

  const studentSeen = await env.connections.withTenantClient(schoolA, (client) =>
    listAnnouncements(client, studentAccess.accountId),
  );
  assert.equal(
    studentSeen.some((row) => row.id === studentOnly.id),
    true,
  );
  assert.equal(
    studentSeen.some((row) => row.id === guardianOnly.id),
    false,
  );
  assert.equal(
    studentSeen.some((row) => row.id === staffOnly.id),
    false,
  );

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        getAnnouncement(client, guardianAccess.accountId, draft.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'ANNOUNCEMENT_NOT_FOUND',
  );
  await env.connections.withTenantClient(schoolA, (client) =>
    archiveAnnouncement(client, adminA.id, schoolWide.id),
  );
  const afterArchive = await env.connections.withTenantClient(schoolA, (client) =>
    listAnnouncements(client, guardianAccess.accountId),
  );
  assert.equal(
    afterArchive.some((row) => row.id === schoolWide.id),
    false,
  );

  const children = await env.connections.withTenantClient(schoolA, (client) =>
    listPortalChildren(client, guardianAccess.accountId),
  );
  assert.equal(children.length, 1);
  assert.equal(children[0]?.id, ctx.linked.id);

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        getPortalStudent(client, guardianAccess.accountId, ctx.unrelated.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'PORTAL_STUDENT_DENIED',
  );
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        getPortalStudent(client, studentAccess.accountId, ctx.unrelated.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'PORTAL_STUDENT_DENIED',
  );
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolB, (client) =>
        getPortalStudent(client, adminB.id, ctx.linked.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'STUDENT_NOT_FOUND',
  );

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        getPortalChildTools(client, guardianAccess.accountId, ctx.unrelated.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'PORTAL_STUDENT_DENIED',
  );
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        addPortalPickup(client, guardianAccess.accountId, ctx.unrelated.id, {
          fullName: 'Other Adult',
          relationship: 'uncle',
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'PORTAL_STUDENT_DENIED',
  );
  const familyHome = await env.connections.withTenantClient(schoolA, (client) =>
    getPortalFamilyHome(client, guardianAccess.accountId),
  );
  assert.equal(familyHome.children.length, 1);
  assert.equal(familyHome.children[0]?.id, ctx.linked.id);
  const linkedTools = await env.connections.withTenantClient(schoolA, (client) =>
    getPortalChildTools(client, guardianAccess.accountId, ctx.linked.id),
  );
  assert.equal(Array.isArray(linkedTools.homework), true);
  assert.equal(Array.isArray(linkedTools.pickup), true);

  try {
    const published = await env.connections.withTenantClient(schoolA, (client) =>
      listPortalPublishedResults(client, guardianAccess.accountId, ctx.linked.id),
    );
    assert.equal(published.length, 1);
    assert.equal(published[0]?.status, 'published');
  } catch (err) {
    assert.equal(
      err instanceof TenantAccessError && err.code === 'FEE_HOLD_RESULTS',
      true,
    );
  }

  const invoices = await env.connections.withTenantClient(schoolA, (client) =>
    listPortalInvoices(client, guardianAccess.accountId, ctx.linked.id),
  );
  assert.equal(invoices.length, 1);
  const invoice = await env.connections.withTenantClient(schoolA, (client) =>
    getPortalInvoice(client, guardianAccess.accountId, ctx.linked.id, invoices[0]!.id),
  );
  assert.equal(invoice.invoice.studentId, ctx.linked.id);

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        listPortalInvoices(client, guardianAccess.accountId, ctx.unrelated.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'PORTAL_STUDENT_DENIED',
  );
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolB, (client) =>
        getAnnouncement(client, adminB.id, schoolWide.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'ANNOUNCEMENT_NOT_FOUND',
  );

  const staffHome = await env.connections.withTenantClient(schoolA, (client) =>
    getStaffPortalHome(client, teacherA.id),
  );
  assert.equal(staffHome.staff?.givenName, 'Tunde');
  assert.equal('salary' in (staffHome.staff ?? {}), false);
  assert.equal(
    staffHome.formTeacherAssignments.some((row) => row.classGroupId === ctx.klass.id),
    true,
  );
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) =>
        listStaffPayItems(client, teacherA.id, staffHome.staff!.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'PAYROLL_ADMIN_REQUIRED',
  );
});

test('DOC-01/IMP-01: documents and student imports stay school-local', async () => {
  const stamp = Date.now();
  const schoolA = await env.provisioner.provision({
    displayName: 'Docs School A',
    slug: `test-docs-a-${stamp}`,
    primaryHost: `docs-a-${stamp}.test.localhost`,
  });
  const schoolB = await env.provisioner.provision({
    displayName: 'Docs School B',
    slug: `test-docs-b-${stamp}`,
    primaryHost: `docs-b-${stamp}.test.localhost`,
  });
  const adminA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: `docs-admin-a-${stamp}@example.test`,
      password: 'Docs-A-Pass-99!',
      displayName: 'Docs Admin A',
      roleId: 'school_admin',
    }),
  );
  const adminB = await env.connections.withTenantClient(schoolB, (client) =>
    createSchoolAccount(client, {
      email: `docs-admin-b-${stamp}@example.test`,
      password: 'Docs-B-Pass-99!',
      displayName: 'Docs Admin B',
      roleId: 'school_admin',
    }),
  );

  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'utf8');
  const doc = await env.connections.withTenantClient(schoolA, (client) =>
    uploadSchoolDocument(client, adminA.id, schoolA.id, {
      title: 'Handbook',
      category: 'general',
      ownerType: 'school',
      ownerId: null,
      originalFilename: 'handbook.pdf',
      declaredMime: 'application/pdf',
      bytes: pdf,
    }),
  );
  assert.equal(doc.downloadable, true);
  assert.equal(doc.scanStatus, 'clean');

  const downloaded = await env.connections.withTenantClient(schoolA, (client) =>
    downloadSchoolDocument(client, adminA.id, doc.id),
  );
  assert.equal(downloaded.bytes.equals(pdf), true);

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolB, (client) =>
        downloadSchoolDocument(client, adminB.id, doc.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'DOC_NOT_FOUND',
  );
  const listB = await env.connections.withTenantClient(schoolB, (client) =>
    listSchoolDocuments(client, adminB.id),
  );
  assert.equal(
    listB.some((d) => d.id === doc.id),
    false,
  );

  const year = await env.connections.withTenantClient(schoolA, (client) =>
    createAcademicYearRecord(client, adminA.id, {
      name: `Docs Year ${stamp}`,
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
    }),
  );
  const grade = await env.connections.withTenantClient(schoolA, (client) =>
    isolationGrade(client, adminA.id, 'DOC'),
  );
  const klass = await env.connections.withTenantClient(schoolA, (client) =>
    createClassGroup(client, adminA.id, {
      academicYearId: year.id,
      gradeLevelId: grade.id,
      name: 'Docs Class A',
    }),
  );
  assert.ok(klass.id);

  const csv = Buffer.from(
    [
      'given_name,family_name,date_of_birth,academic_year_name,class_name,guardian_given_name,guardian_family_name,guardian_relationship',
      `Ngozi,Okoro,2015-03-12,Docs Year ${stamp},Docs Class A,Amaka,Okoro,mother`,
      `Broken,Row,not-a-date,Docs Year ${stamp},Docs Class A,Amaka,Okoro,mother`,
    ].join('\n'),
    'utf8',
  );
  const uploaded = await env.connections.withTenantClient(schoolA, (client) =>
    uploadStudentImport(client, adminA.id, schoolA.id, {
      originalFilename: 'students.csv',
      declaredMime: 'text/csv',
      bytes: csv,
    }),
  );
  assert.equal(uploaded.job.validCount, 1);
  assert.equal(uploaded.job.invalidCount, 1);
  assert.equal(uploaded.job.canCommit, true);

  const committed = await env.connections.withTenantClient(schoolA, (client) =>
    commitStudentImportAtomic(client, adminA.id, uploaded.job.id, `idem-${stamp}`),
  );
  assert.equal(committed.status, 'committed');
  assert.equal(committed.createdCount, 1);
  assert.equal(committed.skippedCount, 1);

  const again = await env.connections.withTenantClient(schoolA, (client) =>
    commitStudentImportAtomic(client, adminA.id, uploaded.job.id, `idem-${stamp}-2`),
  );
  assert.equal(again.createdCount, 1);

  const students = await env.connections.withTenantClient(schoolA, (client) =>
    listStudents(client, { q: 'Ngozi' }),
  );
  assert.equal(students.students.length, 1);

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolB, (client) =>
        getImportJob(client, adminB.id, uploaded.job.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'IMPORT_NOT_FOUND',
  );
  const jobsB = await env.connections.withTenantClient(schoolB, (client) =>
    listImportJobs(client, adminB.id),
  );
  assert.equal(
    jobsB.some((j) => j.id === uploaded.job.id),
    false,
  );
});

test('RPT-01 essential reports are tenant-scoped; fees/staff admin-only; CSV formula-safe', async () => {
  const stamp = Date.now();
  const schoolA = await env.provisioner.provision({
    displayName: 'Reports School A',
    slug: `rpt-a-${stamp}`,
    primaryHost: `rpt-a-${stamp}.test.localhost`,
  });
  const schoolB = await env.provisioner.provision({
    displayName: 'Reports School B',
    slug: `rpt-b-${stamp}`,
    primaryHost: `rpt-b-${stamp}.test.localhost`,
  });
  const adminA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: `admin.rpt.${stamp}@example.test`,
      password: 'Reports-Iso-99!',
      displayName: 'Reports Admin A',
      roleId: 'school_admin',
    }),
  );
  const adminB = await env.connections.withTenantClient(schoolB, (client) =>
    createSchoolAccount(client, {
      email: `admin.rpt.${stamp}@example.test`,
      password: 'Reports-Iso-99!',
      displayName: 'Reports Admin B',
      roleId: 'school_admin',
    }),
  );
  const teacherA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: `teacher.rpt.${stamp}@example.test`,
      password: 'Reports-Iso-99!',
      displayName: 'Reports Teacher A',
      roleId: 'teacher',
    }),
  );

  const year = await env.connections.withTenantClient(schoolA, (client) =>
    createAcademicYearRecord(client, adminA.id, {
      name: `RPT Year ${stamp}`,
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
    }),
  );
  const grade = await env.connections.withTenantClient(schoolA, (client) =>
    isolationGrade(client, adminA.id, 'RPT'),
  );
  const klass = await env.connections.withTenantClient(schoolA, (client) =>
    createClassGroup(client, adminA.id, {
      academicYearId: year.id,
      gradeLevelId: grade.id,
      name: 'Reports Class A',
    }),
  );
  const student = await env.connections.withTenantClient(schoolA, (client) =>
    createStudentDirect(client, adminA.id, {
      givenName: '=Inject',
      familyName: 'Report',
      dateOfBirth: '2015-01-15',
      academicYearId: year.id,
      classGroupId: klass.id,
      guardian: {
        givenName: 'Guard',
        familyName: 'Report',
        relationship: 'mother',
        email: `guard.rpt.${stamp}@example.test`,
      },
    }),
  );
  assert.ok(student.student.id);

  const capsAdmin = await env.connections.withTenantClient(schoolA, (client) =>
    listReportCapabilities(client, adminA.id),
  );
  assert.ok(capsAdmin.some((c) => c.kind === 'fees'));
  assert.ok(capsAdmin.some((c) => c.kind === 'staff'));

  const capsTeacher = await env.connections.withTenantClient(schoolA, (client) =>
    listReportCapabilities(client, teacherA.id),
  );
  assert.equal(
    capsTeacher.some((c) => c.kind === 'fees'),
    false,
  );

  const enrolA = await env.connections.withTenantClient(schoolA, (client) =>
    enrolmentReport(client, adminA.id, { academicYearId: year.id }, { format: 'json' }),
  );
  assert.ok(enrolA.rows.some((r) => r.studentId === student.student.id));
  const csv = buildEnrolmentCsv(enrolA);
  assert.match(csv, /'=Inject/);

  const enrolB = await env.connections.withTenantClient(schoolB, (client) =>
    enrolmentReport(client, adminB.id, {}, { format: 'json' }),
  );
  assert.equal(
    enrolB.rows.some((r) => r.studentId === student.student.id),
    false,
  );

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) => feesReport(client, teacherA.id, {})),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'REPORT_ADMIN_REQUIRED',
  );
  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolA, (client) => staffReport(client, teacherA.id, {})),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'REPORT_ADMIN_REQUIRED',
  );

  const feesEmpty = await env.connections.withTenantClient(schoolA, (client) =>
    feesReport(client, adminA.id, {}, { format: 'json' }),
  );
  assert.equal(feesEmpty.kind, 'fees');
  assert.match(feesEmpty.disclaimer, /not bank/i);
});

test('SCH-01: default campus backfill; multi-campus/arms school-local; arm mismatch rejected', async () => {
  assert.ok(env);
  const schoolA = await env.provisioner.provision({
    displayName: 'Campus School A',
    slug: 'test-campus-a',
    primaryHost: 'campus-a.test.localhost',
  });
  const schoolB = await env.provisioner.provision({
    displayName: 'Campus School B',
    slug: 'test-campus-b',
    primaryHost: 'campus-b.test.localhost',
  });
  const password = 'Campus-School-99!';
  const adminA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: 'campus-admin-a@example.test',
      password,
      displayName: 'Campus Admin A',
    }),
  );
  await env.connections.withTenantClient(schoolB, (client) =>
    createSchoolAccount(client, {
      email: 'campus-admin-b@example.test',
      password,
      displayName: 'Campus Admin B',
    }),
  );

  const defaultA = await env.connections.withTenantClient(schoolA, (client) =>
    getDefaultCampus(client),
  );
  assert.ok(defaultA);
  assert.equal(defaultA.code, 'MAIN');
  assert.equal(defaultA.isDefault, true);
  assert.equal(defaultA.status, 'active');

  const defaultB = await env.connections.withTenantClient(schoolB, (client) =>
    getDefaultCampus(client),
  );
  assert.ok(defaultB);
  assert.equal(defaultB.code, 'MAIN');

  const east = await env.connections.withTenantClient(schoolA, (client) =>
    createCampus(client, adminA.id, {
      code: 'EAST',
      name: 'East campus',
      city: 'Lagos',
    }),
  );
  assert.equal(east.isDefault, false);

  await assert.rejects(
    () =>
      env!.connections.withTenantClient(schoolA, (client) =>
        createCampus(client, adminA.id, { code: 'east', name: 'Duplicate' }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'CAMPUS_DUPLICATE',
  );

  await assert.rejects(
    () =>
      env!.connections.withTenantClient(schoolA, (client) =>
        updateCampus(client, defaultA.id, { status: 'inactive' }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'CAMPUS_DEFAULT_INACTIVE',
  );

  const year = await env.connections.withTenantClient(schoolA, (client) =>
    createAcademicYearRecord(client, adminA.id, {
      name: '2026/2027 Campus',
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
    }),
  );
  const grade = await env.connections.withTenantClient(schoolA, (client) =>
    isolationGrade(client, adminA.id, 'SCH'),
  );
  const klass = await env.connections.withTenantClient(schoolA, (client) =>
    createClassGroup(client, adminA.id, {
      academicYearId: year.id,
      gradeLevelId: grade.id,
      name: 'JSS1 A',
      campusId: east.id,
    }),
  );
  assert.equal(klass.campusId, east.id);

  const armA = await env.connections.withTenantClient(schoolA, (client) =>
    createClassArm(client, adminA.id, {
      classGroupId: klass.id,
      code: 'A',
      name: 'Arm A',
    }),
  );
  const otherClass = await env.connections.withTenantClient(schoolA, (client) =>
    createClassGroup(client, adminA.id, {
      academicYearId: year.id,
      gradeLevelId: grade.id,
      name: 'JSS1 B',
      campusId: defaultA.id,
    }),
  );
  await assert.rejects(
    () =>
      env!.connections.withTenantClient(schoolA, (client) =>
        assertArmBelongsToClass(client, otherClass.id, armA.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'ARM_CLASS_MISMATCH',
  );

  const enrolled = await env.connections.withTenantClient(schoolA, (client) =>
    createStudentDirect(client, adminA.id, {
      academicYearId: year.id,
      classGroupId: klass.id,
      classArmId: armA.id,
      givenName: 'Ada',
      familyName: 'Campus',
      dateOfBirth: '2014-01-15',
      guardian: {
        givenName: 'Guard',
        familyName: 'Campus',
        relationship: 'parent',
      },
    }),
  );
  const enrolments = await env.connections.withTenantClient(schoolA, (client) =>
    listEnrolments(client, enrolled.student.id),
  );
  assert.equal(enrolments[0]?.classArmId, armA.id);
  assert.equal(enrolments[0]?.classGroupId, klass.id);

  const campusesB = await env.connections.withTenantClient(schoolB, (client) =>
    listCampuses(client),
  );
  assert.equal(
    campusesB.some((c) => c.code === 'EAST'),
    false,
  );
  assert.equal(campusesB.filter((c) => c.isDefault).length, 1);
});

test('FEE-01 discounts and refunds: freeze at issue; net collections; isolate schools', async () => {
  assert.ok(env);
  const schoolA = await env.provisioner.provision({
    displayName: 'Fee Disc School A',
    slug: 'test-feedisc-a',
    primaryHost: 'feedisc-a.test.localhost',
  });
  const schoolB = await env.provisioner.provision({
    displayName: 'Fee Disc School B',
    slug: 'test-feedisc-b',
    primaryHost: 'feedisc-b.test.localhost',
  });
  const password = 'Fee-Disc-99!';
  const adminA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: 'feedisc-admin-a@example.test',
      password,
      displayName: 'Fee Admin A',
    }),
  );
  const adminB = await env.connections.withTenantClient(schoolB, (client) =>
    createSchoolAccount(client, {
      email: 'feedisc-admin-b@example.test',
      password,
      displayName: 'Fee Admin B',
    }),
  );
  const bursarA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: 'feedisc-bursar-a@example.test',
      password,
      displayName: 'Fee Bursar A',
      roleId: 'bursar',
    }),
  );
  const accountsB = await env.connections.withTenantClient(schoolB, (client) =>
    createSchoolAccount(client, {
      email: 'feedisc-accounts-b@example.test',
      password,
      displayName: 'Fee Accounts B',
      roleId: 'accounts',
    }),
  );

  const year = await env.connections.withTenantClient(schoolA, (client) =>
    createAcademicYearRecord(client, adminA.id, {
      name: '2026/2027 FeeDisc',
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
    }),
  );
  const term = await env.connections.withTenantClient(schoolA, (client) =>
    createAcademicTerm(client, adminA.id, {
      academicYearId: year.id,
      name: 'Term 1',
      startsOn: '2026-09-01',
      endsOn: '2026-12-15',
      sequenceNo: 1,
    }),
  );
  const grade = await env.connections.withTenantClient(schoolA, (client) =>
    isolationGrade(client, adminA.id, 'SCH'),
  );
  const klass = await env.connections.withTenantClient(schoolA, (client) =>
    createClassGroup(client, adminA.id, {
      academicYearId: year.id,
      gradeLevelId: grade.id,
      name: 'JSS1 FeeDisc',
    }),
  );
  const student = await env.connections.withTenantClient(schoolA, (client) =>
    createStudentDirect(client, adminA.id, {
      academicYearId: year.id,
      classGroupId: klass.id,
      givenName: 'Fee',
      familyName: 'Disc',
      dateOfBirth: '2014-02-02',
      guardian: { givenName: 'G', familyName: 'D', relationship: 'parent' },
    }),
  );

  const schedule = await env.connections.withTenantClient(schoolA, (client) =>
    createFeeSchedule(client, bursarA.id, {
      name: 'Tuition Disc',
      academicYearId: year.id,
      academicTermId: term.id,
      classGroupId: klass.id,
      dueOn: '2026-10-31',
      items: [
        {
          code: 'TUITION',
          description: 'Tuition',
          quantity: 1,
          unitPriceKobo: 10_000_00,
        },
      ],
    }),
  );
  await env.connections.withTenantClient(schoolA, (client) =>
    setFeeScheduleStatus(client, bursarA.id, schedule.id, 'active'),
  );

  await assert.rejects(
    () =>
      env!.connections.withTenantClient(schoolA, (client) =>
        generateInvoices(client, bursarA.id, {
          feeScheduleId: schedule.id,
          studentIds: [student.student.id],
          discounts: [
            {
              studentId: student.student.id,
              kind: 'fixed',
              value: 11_000_00,
              reason: 'Too large',
            },
          ],
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'DISCOUNT_EXCEEDS_GROSS',
  );

  const issued = await env.connections.withTenantClient(schoolA, (client) =>
    generateInvoices(client, bursarA.id, {
      feeScheduleId: schedule.id,
      studentIds: [student.student.id],
      discounts: [
        {
          studentId: student.student.id,
          kind: 'percent',
          value: 10,
          reason: 'Authorized hardship reduction',
        },
      ],
    }),
  );
  assert.equal(issued.invoices.length, 1);
  assert.equal(issued.invoices[0]?.grossKobo, 10_000_00);
  assert.equal(issued.invoices[0]?.discountKobo, 1_000_00);
  assert.equal(issued.invoices[0]?.totalKobo, 9_000_00);
  assert.ok(issued.invoices[0]?.discount);
  const invoiceId = issued.invoices[0]!.id;

  const frozen = await env.connections.withTenantClient(schoolA, (client) =>
    getInvoice(client, adminA.id, invoiceId),
  );
  assert.equal(frozen.totalKobo, 9_000_00);
  assert.equal(frozen.grossKobo, 10_000_00);

  const payment = await env.connections.withTenantClient(schoolA, (client) =>
    recordManualPayment(client, bursarA.id, {
      studentId: student.student.id,
      amountKobo: 9_000_00,
      method: 'cash',
      paidOn: '2026-10-28',
      idempotencyKey: 'feedisc-pay-1',
      allocations: [{ invoiceId, amountKobo: 9_000_00 }],
    }),
  );
  assert.equal(payment.refundableKobo, 9_000_00);

  const refund1 = await env.connections.withTenantClient(schoolA, (client) =>
    recordPaymentRefund(client, bursarA.id, payment.id, {
      invoiceId,
      amountKobo: 3_000_00,
      reason: 'Partial overpayment return',
      idempotencyKey: 'feedisc-ref-1',
    }),
  );
  assert.equal(refund1.refund.confirmation, 'staff_recorded');
  assert.equal(refund1.payment.refundedKobo, 3_000_00);

  const replay = await env.connections.withTenantClient(schoolA, (client) =>
    recordPaymentRefund(client, bursarA.id, payment.id, {
      invoiceId,
      amountKobo: 3_000_00,
      reason: 'Partial overpayment return',
      idempotencyKey: 'feedisc-ref-1',
    }),
  );
  assert.equal(replay.refund.id, refund1.refund.id);

  await assert.rejects(
    () =>
      env!.connections.withTenantClient(schoolA, (client) =>
        recordPaymentRefund(client, bursarA.id, payment.id, {
          invoiceId,
          amountKobo: 7_000_00,
          reason: 'Exceeds remaining',
          idempotencyKey: 'feedisc-ref-over',
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'REFUND_EXCEEDS_ALLOCATION',
  );

  await env.connections.withTenantClient(schoolA, (client) =>
    recordPaymentRefund(client, bursarA.id, payment.id, {
      invoiceId,
      amountKobo: 2_000_00,
      reason: 'Second partial refund',
      idempotencyKey: 'feedisc-ref-2',
    }),
  );

  const afterRefunds = await env.connections.withTenantClient(schoolA, (client) =>
    getInvoice(client, adminA.id, invoiceId),
  );
  assert.equal(afterRefunds.refundedKobo, 5_000_00);
  assert.equal(afterRefunds.allocatedKobo, 4_000_00);
  assert.equal(afterRefunds.outstandingKobo, 5_000_00);
  assert.equal(afterRefunds.settlement, 'partial');

  await assert.rejects(
    () =>
      env!.connections.withTenantClient(schoolA, (client) =>
        reversePayment(client, bursarA.id, payment.id, 'Should fail with refunds'),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'PAYMENT_HAS_REFUNDS',
  );

  await assert.rejects(
    () =>
      env!.connections.withTenantClient(schoolB, (client) =>
        getInvoice(client, adminB.id, invoiceId),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'INVOICE_NOT_FOUND',
  );
  await assert.rejects(
    () =>
      env!.connections.withTenantClient(schoolB, (client) =>
        recordPaymentRefund(client, accountsB.id, payment.id, {
          invoiceId,
          amountKobo: 100,
          reason: 'Cross tenant',
          idempotencyKey: 'feedisc-x',
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'PAYMENT_NOT_FOUND',
  );
});
