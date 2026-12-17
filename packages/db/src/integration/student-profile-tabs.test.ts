import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createSchoolAccount } from '../school-auth.js';
import {
  createAcademicYearRecord,
  createAcademicTerm,
  createGradeLevel,
  createClassGroup,
} from '../academics.js';
import { createStudentDirect, updateStudent } from '../admissions.js';
import { getStudentDetailBundle } from '../student-lifecycle.js';
import {
  createFeeSchedule,
  generateInvoices,
  listStudentFeeAccounts,
  setFeeScheduleStatus,
  setInvoicePaymentPromise,
  setInvoiceSchoolTransport,
} from '../fees.js';
import { getStudent } from '../admissions.js';
import { TenantAccessError } from '../errors.js';
import { createTestEnv, destroyTestEnv, type TestEnv } from './test-harness.js';

let env: TestEnv;

before(async () => {
  env = await createTestEnv();
});

after(async () => {
  if (env) await destroyTestEnv(env);
});

test('student bio extended fields, enrollment current flag, life-goal RBAC, fees accounts + promise', async () => {
  const stamp = Date.now();
  const school = await env.provisioner.provision({
    displayName: `SDP School ${stamp}`,
    slug: `sdp-${stamp}`,
    primaryHost: `sdp-${stamp}.test.localhost`,
  });

  const admin = await env.connections.withTenantClient(school, (client) =>
    createSchoolAccount(client, {
      email: `admin.sdp.${stamp}@example.test`,
      password: 'Correct-Horse-Admin-99!',
      displayName: 'SDP Admin',
      roleId: 'school_admin',
    }),
  );
  const teacher = await env.connections.withTenantClient(school, (client) =>
    createSchoolAccount(client, {
      email: `teach.sdp.${stamp}@example.test`,
      password: 'Correct-Horse-Teach-99!',
      displayName: 'SDP Teacher',
      roleId: 'teacher',
    }),
  );
  const bursar = await env.connections.withTenantClient(school, (client) =>
    createSchoolAccount(client, {
      email: `bursar.sdp.${stamp}@example.test`,
      password: 'Correct-Horse-Bursar-99!',
      displayName: 'SDP Bursar',
      roleId: 'bursar',
    }),
  );

  const ctx = await env.connections.withTenantClient(school, async (client) => {
    const year = await createAcademicYearRecord(client, admin.id, {
      name: `AY-SDP-${stamp}`,
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
    });
    const term = await createAcademicTerm(client, admin.id, {
      academicYearId: year.id,
      name: 'Term 1',
      startsOn: '2026-09-01',
      endsOn: '2026-12-15',
      sequenceNo: 1,
    });
    const grade = await createGradeLevel(client, admin.id, {
      code: `SD${String(stamp).slice(-3)}`,
      displayName: 'SDP Grade',
      educationStage: 'JSS',
      sequenceNo: Number(String(stamp).slice(-4)),
    });
    const klass = await createClassGroup(client, admin.id, {
      academicYearId: year.id,
      gradeLevelId: grade.id,
      name: `SDP ${stamp}`,
    });
    const { student } = await createStudentDirect(client, admin.id, {
      academicYearId: year.id,
      classGroupId: klass.id,
      givenName: 'Aisha',
      familyName: 'Profile',
      dateOfBirth: '2015-02-27',
      gender: 'female',
      addressLine: '8 Ahmadu Bello Way, Abuja',
      guardian: {
        givenName: 'Guard',
        familyName: 'Profile',
        relationship: 'parent',
        email: `g.sdp.${stamp}@example.test`,
      },
    });
    return { year, term, klass, student };
  });

  const updated = await env.connections.withTenantClient(school, (client) =>
    updateStudent(client, ctx.student.id, {
      nationality: 'Nigerian',
      religion: 'Islam',
      notes: 'Seed note',
      stateOfOrigin: 'Kano',
      // Bursary-owned — ignored on bio patch
      transportThisTerm: 'Not on a school bus route',
      libraryBooksOut: 'None',
      hostelThisTerm: 'Not a boarder this term',
      feePaymentRisk: 'too_new',
    }),
  );
  assert.equal(updated.nationality, 'Nigerian');
  assert.equal(updated.transportThisTerm, null);
  assert.equal(updated.feePaymentRisk, null);

  const adminBundle = await env.connections.withTenantClient(school, (client) =>
    getStudentDetailBundle(client, ctx.student.id, admin.id),
  );
  assert.equal(adminBundle.capabilities.canEditProfile, true);
  assert.equal(adminBundle.capabilities.canViewLifeGoals, true);
  assert.equal(adminBundle.capabilities.canWriteLifeGoals, true);
  assert.equal(adminBundle.capabilities.canViewFees, true);
  assert.equal(adminBundle.capabilities.canEditFees, true);
  assert.ok(adminBundle.enrolments.some((e) => e.isCurrent));
  assert.equal(adminBundle.feePaymentRisk.effective, 'too_new');

  const teacherBundle = await env.connections.withTenantClient(school, (client) =>
    getStudentDetailBundle(client, ctx.student.id, teacher.id),
  );
  assert.equal(teacherBundle.capabilities.canViewLifeGoals, false);
  assert.equal(teacherBundle.lifeGoals.length, 0);
  assert.equal(teacherBundle.capabilities.canViewFees, false);
  assert.equal(teacherBundle.feeAccounts, null);

  const schedule = await env.connections.withTenantClient(school, (client) =>
    createFeeSchedule(client, bursar.id, {
      name: `SDP fees ${stamp}`,
      academicYearId: ctx.year.id,
      academicTermId: ctx.term.id,
      classGroupId: ctx.klass.id,
      dueOn: '2026-10-15',
      items: [{ code: 'TUITION', description: 'Tuition', quantity: 1, unitPriceKobo: 5_000_00 }],
    }),
  );
  await env.connections.withTenantClient(school, (client) =>
    setFeeScheduleStatus(client, bursar.id, schedule.id, 'active'),
  );
  const issued = await env.connections.withTenantClient(school, (client) =>
    generateInvoices(client, bursar.id, {
      feeScheduleId: schedule.id,
      studentIds: [ctx.student.id],
    }),
  );
  assert.equal(issued.invoices.length, 1);
  const invoiceId = issued.invoices[0]!.id;
  assert.equal(issued.invoices[0]!.accountStatus, 'owing');
  assert.equal(issued.invoices[0]!.usesSchoolTransport, false);

  const afterIssue = await env.connections.withTenantClient(school, (client) =>
    getStudent(client, ctx.student.id),
  );
  assert.equal(afterIssue.transportThisTerm, 'No');
  assert.equal(afterIssue.feePaymentRisk, 'too_new');

  const withBus = await env.connections.withTenantClient(school, (client) =>
    setInvoiceSchoolTransport(client, bursar.id, invoiceId, true),
  );
  assert.equal(withBus.usesSchoolTransport, true);
  const afterBus = await env.connections.withTenantClient(school, (client) =>
    getStudent(client, ctx.student.id),
  );
  assert.equal(afterBus.transportThisTerm, 'Yes');

  const promised = await env.connections.withTenantClient(school, (client) =>
    setInvoicePaymentPromise(client, bursar.id, invoiceId, {
      promisedPayOn: '2026-11-30',
      promisedNote: 'Parent pledged',
    }),
  );
  assert.equal(promised.accountStatus, 'promised');
  assert.equal(promised.promisedPayOn, '2026-11-30');

  const accounts = await env.connections.withTenantClient(school, (client) =>
    listStudentFeeAccounts(client, admin.id, ctx.student.id),
  );
  assert.equal(accounts.canEdit, true);
  assert.equal(accounts.summary.promisedCount, 1);
  assert.equal(accounts.rows[0]?.accountStatus, 'promised');
  assert.equal(accounts.rows[0]?.usesSchoolTransport, true);

  await assert.rejects(
    () =>
      env.connections.withTenantClient(school, (client) =>
        listStudentFeeAccounts(client, teacher.id, ctx.student.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'FEE_VIEW_DENIED',
  );
});
