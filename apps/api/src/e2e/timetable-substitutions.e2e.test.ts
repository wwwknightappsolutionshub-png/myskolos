import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import {
  createSchoolAccount,
  createStaffProfile,
  substitutionCalendarToday,
  substitutionWeekdayFromIsoDate,
} from '@myskolos/db';
import { createHttpApp } from '../create-app.js';
import {
  TEST_ORIGIN,
  loginSession,
  postUnsafe,
  postWithSession,
  putWithSession,
} from './http-helpers.js';

function loadDotEnv(): void {
  const candidates = [resolve(process.cwd(), '../../.env'), resolve(process.cwd(), '.env')];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const i = t.indexOf('=');
      if (i < 0) continue;
      const k = t.slice(0, i);
      const v = t.slice(i + 1);
      if (!(k in process.env)) process.env[k] = v;
    }
  }
}

let app: INestApplication;
let env: TestEnv;
let hostA: string;
let hostB: string;
const stamp = Date.now();
const password = 'L1-Sub-E2E-99!';
const adminEmail = `admin.l1.${stamp}@example.test`;
const adminBEmail = `admin.l1b.${stamp}@example.test`;
const teacherEmail = `teach.l1.${stamp}@example.test`;
const coverEmail = `cover.l1.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'L1 Sub A',
    slug: `l1-a-${stamp}`,
    primaryHost: `l1-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'L1 Sub B',
    slug: `l1-b-${stamp}`,
    primaryHost: `l1-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'L1 Admin' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'L1 Admin B' },
    201,
  );
  const tenantA = await env.registry.getById(a.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    const teacher = await createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'Planned Teacher',
      roleId: 'teacher',
    });
    await createStaffProfile(client, teacher.id, {
      givenName: 'Planned',
      familyName: 'Teacher',
      accountId: teacher.id,
    });
    const cover = await createSchoolAccount(client, {
      email: coverEmail,
      password,
      displayName: 'Cover Teacher',
      roleId: 'teacher',
    });
    await createStaffProfile(client, cover.id, {
      givenName: 'Cover',
      familyName: 'Teacher',
      accountId: cover.id,
    });
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test(
  'L1 substitutions: create, clash, teacher deny, cancel, School B isolation',
  {
    timeout: 180000,
  },
  async () => {
    const admin = await loginSession(app, hostA, { email: adminEmail, password });
    const adminB = await loginSession(app, hostB, { email: adminBEmail, password });
    const teacher = await loginSession(app, hostA, { email: teacherEmail, password });
    const agent = () => request(app.getHttpServer());

    const year = await postWithSession(
      app,
      hostA,
      '/api/v1/school/academic-years',
      { name: `L1 Year ${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
      admin,
      201,
    );
    const yearId = year.body.academicYear.id as string;
    await postWithSession(
      app,
      hostA,
      '/api/v1/school/academic-terms',
      {
        academicYearId: yearId,
        name: 'Term 1',
        startsOn: '2026-09-01',
        endsOn: '2026-12-15',
        sequenceNo: 1,
      },
      admin,
      201,
    );
    const grade = await postWithSession(
      app,
      hostA,
      '/api/v1/school/grade-levels',
      {
        code: `L1${String(stamp).slice(-4)}`,
        displayName: 'L1 Grade',
        educationStage: 'JSS',
        sequenceNo: 71,
      },
      admin,
      201,
    );
    const klassA = await postWithSession(
      app,
      hostA,
      '/api/v1/school/classes',
      { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'L1 A' },
      admin,
      201,
    );
    const klassB = await postWithSession(
      app,
      hostA,
      '/api/v1/school/classes',
      { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'L1 B' },
      admin,
      201,
    );
    const classAId = klassA.body.class.id as string;
    const classBId = klassB.body.class.id as string;
    const subject = await postWithSession(
      app,
      hostA,
      '/api/v1/school/subjects',
      { code: `L1${String(stamp).slice(-4)}`, name: 'English' },
      admin,
      201,
    );
    const subjectId = subject.body.subject.id as string;

    const staffList = await agent()
      .get('/api/v1/staff')
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    const planned = (
      staffList.body.staff as Array<{ id: string; familyName: string; givenName: string }>
    ).find((s) => s.givenName === 'Planned');
    const cover = (
      staffList.body.staff as Array<{ id: string; familyName: string; givenName: string }>
    ).find((s) => s.givenName === 'Cover');
    assert.ok(planned);
    assert.ok(cover);

    await putWithSession(
      app,
      hostA,
      '/api/v1/timesheet/bell-schedule',
      {
        weekDays: [1, 2, 3, 4, 5],
        periods: [{ name: 'Period 1', kind: 'lesson', startsAt: '08:00', endsAt: '08:40' }],
      },
      admin,
      200,
    );
    const bell = await agent()
      .get('/api/v1/timesheet/bell-schedule')
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    const periodId = (bell.body.schedule.periods as Array<{ id: string }>)[0]?.id;
    assert.ok(periodId);

    const ttA = await postWithSession(
      app,
      hostA,
      '/api/v1/timesheet/timetable',
      { classGroupId: classAId, academicYearId: yearId, mode: 'empty' },
      admin,
      201,
    );
    const ttB = await postWithSession(
      app,
      hostA,
      '/api/v1/timesheet/timetable',
      { classGroupId: classBId, academicYearId: yearId, mode: 'empty' },
      admin,
      201,
    );
    await putWithSession(
      app,
      hostA,
      `/api/v1/timesheet/timetable/${ttA.body.timetable.id}/slots`,
      {
        bellPeriodId: periodId,
        weekday: 1,
        subjectId,
        staffProfileId: planned.id,
      },
      admin,
      200,
    );

    const loaded = await agent()
      .get(`/api/v1/timesheet/timetable?classGroupId=${classAId}&academicYearId=${yearId}`)
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    const slot = (
      loaded.body.active.slots as Array<{ id: string; weekday: number; bellPeriodId: string }>
    ).find((s) => s.weekday === 1 && s.bellPeriodId === periodId);
    assert.ok(slot);

    const todayLagos = substitutionCalendarToday();
    const weekdayToday = substitutionWeekdayFromIsoDate(todayLagos);
    const [yy, mm, dd] = todayLagos.split('-').map(Number);
    const monday = new Date(Date.UTC(yy!, mm! - 1, dd! - (weekdayToday - 1)))
      .toISOString()
      .slice(0, 10);
    const created = await postWithSession(
      app,
      hostA,
      '/api/v1/timetable/substitutions',
      {
        slotId: slot.id,
        onDate: monday,
        coverStaffProfileId: cover.id,
        reason: 'Sick',
      },
      admin,
      201,
    );
    assert.equal(created.body.substitution.status, 'active');
    assert.equal(created.body.substitution.coverStaffProfileId, cover.id);
    const subId = created.body.substitution.id as string;

    const weekdayMismatch = await postWithSession(
      app,
      hostA,
      '/api/v1/timetable/substitutions',
      {
        slotId: slot.id,
        onDate: '2026-11-03',
        coverStaffProfileId: cover.id,
      },
      admin,
      403,
    );
    assert.equal(weekdayMismatch.body.code, 'SUB_WEEKDAY_MISMATCH');

    const sameTeacher = await postWithSession(
      app,
      hostA,
      '/api/v1/timetable/substitutions',
      {
        slotId: slot.id,
        onDate: '2026-11-09',
        coverStaffProfileId: planned.id,
      },
      admin,
      403,
    );
    assert.equal(sameTeacher.body.code, 'SUB_COVER_SAME');

    await putWithSession(
      app,
      hostA,
      `/api/v1/timesheet/timetable/${ttB.body.timetable.id}/slots`,
      {
        bellPeriodId: periodId,
        weekday: 1,
        staffProfileId: cover.id,
      },
      admin,
      200,
    );
    const clash = await postWithSession(
      app,
      hostA,
      '/api/v1/timetable/substitutions',
      {
        slotId: slot.id,
        onDate: '2026-11-16',
        coverStaffProfileId: cover.id,
      },
      admin,
      403,
    );
    assert.equal(clash.body.code, 'TIMETABLE_TEACHER_CLASH');

    await postWithSession(
      app,
      hostA,
      '/api/v1/timetable/substitutions',
      {
        slotId: slot.id,
        onDate: monday,
        coverStaffProfileId: cover.id,
      },
      teacher,
      403,
    );
    await postWithSession(
      app,
      hostA,
      `/api/v1/timetable/substitutions/${subId}/cancel`,
      {},
      teacher,
      403,
    );

    const teacherList = await agent()
      .get('/api/v1/timetable/substitutions')
      .set('Host', hostA)
      .set('Cookie', teacher.cookies)
      .expect(200);
    assert.equal(
      (teacherList.body.substitutions as Array<{ id: string }>).some((s) => s.id === subId),
      true,
    );

    const schoolB = await agent()
      .get('/api/v1/timetable/substitutions')
      .set('Host', hostB)
      .set('Cookie', adminB.cookies)
      .expect(200);
    assert.equal(
      (schoolB.body.substitutions as Array<{ id: string }>).some((s) => s.id === subId),
      false,
    );
    await postWithSession(
      app,
      hostB,
      `/api/v1/timetable/substitutions/${subId}/cancel`,
      {},
      adminB,
      403,
    );

    const pupil = await postWithSession(
      app,
      hostA,
      '/api/v1/students',
      {
        academicYearId: yearId,
        classGroupId: classAId,
        givenName: 'Ife',
        familyName: 'Cover',
        dateOfBirth: '2014-03-03',
        guardian: {
          givenName: 'Ngozi',
          familyName: 'Cover',
          relationship: 'mother',
        },
      },
      admin,
      201,
    );
    const studentId = pupil.body.student.id as string;
    const pupilDetail = await agent()
      .get(`/api/v1/students/${studentId}`)
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    const guardianId = (pupilDetail.body.guardians[0].guardianId ??
      pupilDetail.body.guardians[0].guardian?.id) as string;
    assert.ok(guardianId);
    const guardianEmail = `gua.l1.${stamp}@example.test`;
    await postWithSession(
      app,
      hostA,
      '/api/v1/portal/access/guardian',
      {
        guardianId,
        email: guardianEmail,
        password,
        displayName: 'L1 Guardian',
      },
      admin,
      201,
    );
    const guardian = await loginSession(app, hostA, { email: guardianEmail, password });
    await agent()
      .get('/api/v1/timetable/substitutions')
      .set('Host', hostA)
      .set('Cookie', guardian.cookies)
      .expect(403);

    const unpublishedTools = await agent()
      .get(`/api/v1/portal/children/${studentId}/tools`)
      .set('Host', hostA)
      .set('Cookie', guardian.cookies)
      .expect(200);
    assert.equal(unpublishedTools.body.tools.timetable.published, false);

    await postWithSession(
      app,
      hostA,
      `/api/v1/timesheet/timetable/${ttA.body.timetable.id}/publish`,
      {},
      admin,
      200,
    );
    const overlayTools = await agent()
      .get(`/api/v1/portal/children/${studentId}/tools`)
      .set('Host', hostA)
      .set('Cookie', guardian.cookies)
      .expect(200);
    assert.equal(overlayTools.body.tools.timetable.published, true);
    const covered = (
      overlayTools.body.tools.timetable.slots as Array<{
        id: string;
        coverTeacherName: string | null;
        teacherName: string | null;
        plannedTeacherName?: string | null;
      }>
    ).find((s) => s.id === slot.id);
    assert.ok(covered);
    assert.match(String(covered.coverTeacherName), /Cover/);

    const cancelled = await postWithSession(
      app,
      hostA,
      `/api/v1/timetable/substitutions/${subId}/cancel`,
      {},
      admin,
      200,
    );
    assert.equal(cancelled.body.substitution.status, 'cancelled');
    assert.ok(cancelled.body.substitution.cancelledAt);

    const afterCancel = await agent()
      .get(`/api/v1/portal/children/${studentId}/tools`)
      .set('Host', hostA)
      .set('Cookie', guardian.cookies)
      .expect(200);
    const restored = (
      afterCancel.body.tools.timetable.slots as Array<{
        id: string;
        coverTeacherName: string | null;
        teacherName: string | null;
      }>
    ).find((s) => s.id === slot.id);
    assert.ok(restored);
    assert.equal(restored.coverTeacherName, null);
    assert.match(String(restored.teacherName), /Planned/);
  },
);
