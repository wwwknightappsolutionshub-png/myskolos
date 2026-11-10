import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createSchoolAccount } from '../school-auth.js';
import {
  createAcademicYearRecord,
  createAcademicTerm,
  createGradeLevel,
  createClassGroup,
} from '../academics.js';
import { createStudentDirect } from '../admissions.js';
import { createFormTeacherAssignment } from '../assignments.js';
import { createStaffProfile } from '../staff.js';
import {
  clockPupilsIdAttendance,
  issuePupilsIdCards,
  listPupilsIdRoster,
  resolvePupilsIdScan,
} from '../pupils-id.js';
import { upsertSchoolProfile } from '../school-setup.js';
import { TenantAccessError } from '../errors.js';
import { createTestEnv, destroyTestEnv, type TestEnv } from './test-harness.js';

let env: TestEnv;

before(async () => {
  env = await createTestEnv();
});

after(async () => {
  if (env) await destroyTestEnv(env);
});

test('pupils ID issue embeds QR; form teacher clocks in/out; outsider denied', async () => {
  const stamp = Date.now();
  const school = await env.provisioner.provision({
    displayName: `PID School ${stamp}`,
    slug: `pid-${stamp}`,
    primaryHost: `pid-${stamp}.test.localhost`,
  });

  const admin = await env.connections.withTenantClient(school, (client) =>
    createSchoolAccount(client, {
      email: `admin.pid.${stamp}@example.test`,
      password: 'Correct-Horse-Admin-99!',
      displayName: 'Admin PID',
      roleId: 'school_admin',
    }),
  );

  await env.connections.withTenantClient(school, (client) =>
    upsertSchoolProfile(client, admin.id, {
      displayName: `PID Academy ${stamp}`,
      phone: '08012345678',
      email: `office.pid.${stamp}@example.test`,
      countryCode: 'NG',
    }),
  );

  const teacherAcc = await env.connections.withTenantClient(school, (client) =>
    createSchoolAccount(client, {
      email: `teacher.pid.${stamp}@example.test`,
      password: 'Correct-Horse-Teach-99!',
      displayName: 'Teacher PID',
      roleId: 'teacher',
    }),
  );

  const outsider = await env.connections.withTenantClient(school, (client) =>
    createSchoolAccount(client, {
      email: `out.pid.${stamp}@example.test`,
      password: 'Correct-Horse-Out-99!',
      displayName: 'Outsider',
      roleId: 'teacher',
    }),
  );

  const ctx = await env.connections.withTenantClient(school, async (client) => {
    const year = await createAcademicYearRecord(client, admin.id, {
      name: `PID ${stamp}`,
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
      status: 'active',
    });
    await createAcademicTerm(client, admin.id, {
      academicYearId: year.id,
      name: 'Term 1',
      startsOn: '2026-09-01',
      endsOn: '2026-12-15',
      sequenceNo: 1,
    });
    const grade = await createGradeLevel(client, admin.id, {
      code: `P${String(stamp).slice(-4)}`,
      displayName: 'PID Grade',
      educationStage: 'JSS',
      sequenceNo: Number(String(stamp).slice(-5)),
    });
    const klass = await createClassGroup(client, admin.id, {
      academicYearId: year.id,
      gradeLevelId: grade.id,
      name: `PID ${stamp}`,
    });
    const staff = await createStaffProfile(client, admin.id, {
      accountId: teacherAcc.id,
      givenName: 'Form',
      familyName: 'Teacher',
    });
    await createFormTeacherAssignment(client, admin.id, {
      staffProfileId: staff.id,
      classGroupId: klass.id,
      startsOn: '2026-09-01',
    });
    const created = await createStudentDirect(client, admin.id, {
      givenName: 'Ada',
      familyName: `Pid${stamp}`,
      dateOfBirth: '2015-03-01',
      academicYearId: year.id,
      classGroupId: klass.id,
      guardian: {
        givenName: 'Guard',
        familyName: 'Pid',
        relationship: 'parent',
        email: `g.pid.${stamp}@example.test`,
      },
    });
    return { year, klass, student: created.student, staff };
  });

  const issued = await env.connections.withTenantClient(school, (client) =>
    issuePupilsIdCards(client, admin.id, {
      academicYearId: ctx.year.id,
      studentIds: [ctx.student.id],
    }),
  );
  assert.equal(issued.issued, 1);
  assert.ok(issued.cards[0]?.qrToken);
  assert.ok(issued.cards[0]?.cardNumber?.startsWith('ID-'));

  const roster = await env.connections.withTenantClient(school, (client) =>
    listPupilsIdRoster(client, { academicYearId: ctx.year.id }),
  );
  const row = roster.rows.find((r) => r.studentId === ctx.student.id);
  assert.ok(row?.qrToken);
  assert.equal(row?.cardIssued, true);

  const anon = await env.connections.withTenantClient(school, (client) =>
    resolvePupilsIdScan(client, row!.qrToken!, null),
  );
  assert.equal(anon.givenName, 'Ada');
  assert.equal(anon.viewer.canClockAttendance, false);
  assert.equal(anon.photoDocumentId, null);

  const asTeacher = await env.connections.withTenantClient(school, (client) =>
    resolvePupilsIdScan(client, row!.qrToken!, teacherAcc.id),
  );
  assert.equal(asTeacher.viewer.canClockAttendance, true);

  const clockIn = await env.connections.withTenantClient(school, (client) =>
    clockPupilsIdAttendance(client, teacherAcc.id, row!.qrToken!, 'in'),
  );
  assert.equal(clockIn.action, 'in');
  assert.ok(clockIn.clockedInAt);
  assert.equal(clockIn.clockedOutAt, null);

  await assert.rejects(
    () =>
      env.connections.withTenantClient(school, (client) =>
        clockPupilsIdAttendance(client, outsider.id, row!.qrToken!, 'in'),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'REGISTER_SCOPE_REQUIRED',
  );

  const clockOut = await env.connections.withTenantClient(school, (client) =>
    clockPupilsIdAttendance(client, teacherAcc.id, row!.qrToken!, 'out'),
  );
  assert.equal(clockOut.action, 'out');
  assert.ok(clockOut.clockedOutAt);

  const after = await env.connections.withTenantClient(school, (client) =>
    resolvePupilsIdScan(client, row!.qrToken!, teacherAcc.id),
  );
  assert.equal(after.attendance.status, 'present');
  assert.ok(after.attendance.clockedInAt);
  assert.ok(after.attendance.clockedOutAt);
});
