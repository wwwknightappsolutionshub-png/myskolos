import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createTestEnv, destroyTestEnv, type TestEnv } from './test-harness.js';
import { createSchoolAccount } from '../school-auth.js';
import { createAcademicYearRecord, createClassGroup, createGradeLevel, listGradeLevels } from '../academics.js';
import { createStudentDirect } from '../admissions.js';
import { attendanceCalendarToday, saveAttendanceRegister } from '../attendance.js';
import { attendedShare } from '../school-dashboard.js';
import {
  attendanceClassComparisons,
  attendanceRegisterSummary,
  attendanceSchoolTrends,
} from '../attendance-analytics.js';

let env: TestEnv;

before(async () => {
  env = await createTestEnv();
});

after(async () => {
  if (env) await destroyTestEnv(env);
});

test('attendance analytics counts only saved register marks and uses attendedShare', async () => {
  const stamp = Date.now();
  const school = await env.provisioner.provision({
    displayName: `Att analytics ${stamp}`,
    slug: `att-an-${stamp}`,
    primaryHost: `att-an-${stamp}.test.localhost`,
  });
  const admin = await env.connections.withTenantClient(school, (client) =>
    createSchoolAccount(client, {
      email: `att-an-${stamp}@example.test`,
      password: 'Att-Analytics-99!',
      displayName: 'Analytics Admin',
    }),
  );

  const ctx = await env.connections.withTenantClient(school, async (client) => {
    const today = attendanceCalendarToday();
    const yearStart = `${today.slice(0, 4)}-09-01`;
    const yearEnd = `${Number(today.slice(0, 4)) + 1}-07-31`;
    const year = await createAcademicYearRecord(client, admin.id, {
      name: `Y${stamp}`,
      startsOn: yearStart,
      endsOn: yearEnd,
    });
    const existing = await listGradeLevels(client);
    const maxSeq = existing.reduce((m, g) => Math.max(m, g.sequenceNo), 0);
    const grade = await createGradeLevel(client, admin.id, {
      code: `ANA${String(stamp).slice(-4)}`,
      displayName: `Analytics grade ${stamp}`,
      educationStage: 'JSS',
      sequenceNo: maxSeq + 1,
    });
    const klass = await createClassGroup(client, admin.id, {
      academicYearId: year.id,
      gradeLevelId: grade.id,
      name: 'JSS1 Analytics',
    });
    const pupil = await createStudentDirect(client, admin.id, {
      academicYearId: year.id,
      classGroupId: klass.id,
      givenName: 'Test',
      familyName: 'Pupil',
      dateOfBirth: '2014-01-02',
      guardian: {
        givenName: 'Guard',
        familyName: 'Ian',
        relationship: 'mother',
        email: `guard-${stamp}@example.test`,
      },
    });
    const date = today;
    await saveAttendanceRegister(client, admin.id, {
      classGroupId: klass.id,
      date,
      records: [{ studentId: pupil.student.id, status: 'present' }],
    });
    return { classId: klass.id, date };
  });

  const summary = await env.connections.withTenantClient(school, (client) =>
    attendanceRegisterSummary(client, admin.id, ctx.classId, ctx.date, ctx.date),
  );
  assert.equal(summary.registerDays, 1);
  assert.equal(summary.marked, 1);
  assert.equal(summary.attendedPercent, attendedShare({ present: 1, late: 0, absent: 0, excused: 0 }));

  const schoolTrends = await env.connections.withTenantClient(school, (client) =>
    attendanceSchoolTrends(client, admin.id, ctx.date, ctx.date, 'day'),
  );
  assert.equal(schoolTrends.points.length, 1);

  const compare = await env.connections.withTenantClient(school, (client) =>
    attendanceClassComparisons(client, admin.id, ctx.date, ctx.date),
  );
  assert.equal(compare.rows.length, 1);
  assert.equal(compare.rows[0].attendedPercent, 100);
});