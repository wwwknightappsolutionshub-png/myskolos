import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createSchoolAccount, createStaffProfile } from '@myskolos/db';
import { createHttpApp } from '../create-app.js';
import {
  TEST_ORIGIN,
  loginSession,
  postUnsafe,
  postWithSession,
  patchWithSession,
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
const password = 'L3-Hw-E2E-99!';
const adminEmail = `admin.l3.${stamp}@example.test`;
const adminBEmail = `admin.l3b.${stamp}@example.test`;
const teacherEmail = `teach.l3.${stamp}@example.test`;
const otherEmail = `other.l3.${stamp}@example.test`;
const studentEmail = `student.l3.${stamp}@example.test`;
const parentEmail = `parent.l3.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'L3 Hw A',
    slug: `l3-a-${stamp}`,
    primaryHost: `l3-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'L3 Hw B',
    slug: `l3-b-${stamp}`,
    primaryHost: `l3-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'L3 Admin' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'L3 Admin B' },
    201,
  );
  const tenantA = await env.registry.getById(a.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    const teacher = await createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'Assigned Teacher',
      roleId: 'teacher',
    });
    await createStaffProfile(client, teacher.id, {
      givenName: 'Assigned',
      familyName: 'Teacher',
      accountId: teacher.id,
    });
    const other = await createSchoolAccount(client, {
      email: otherEmail,
      password,
      displayName: 'Other Teacher',
      roleId: 'teacher',
    });
    await createStaffProfile(client, other.id, {
      givenName: 'Other',
      familyName: 'Teacher',
      accountId: other.id,
    });
    await createSchoolAccount(client, {
      email: studentEmail,
      password,
      displayName: 'L3 Student',
      roleId: 'student',
    });
    await createSchoolAccount(client, {
      email: parentEmail,
      password,
      displayName: 'L3 Parent',
      roleId: 'parent',
    });
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test(
  'L3 homework: draft, publish, teacher scope, other-teacher deny, School B isolation',
  { timeout: 180000 },
  async () => {
    const admin = await loginSession(app, hostA, { email: adminEmail, password });
    const adminB = await loginSession(app, hostB, { email: adminBEmail, password });
    const teacher = await loginSession(app, hostA, { email: teacherEmail, password });
    const other = await loginSession(app, hostA, { email: otherEmail, password });
    const student = await loginSession(app, hostA, { email: studentEmail, password });
    const parent = await loginSession(app, hostA, { email: parentEmail, password });
    const agent = () => request(app.getHttpServer());

    await agent().get('/api/v1/homework').set('Host', hostA).expect(401);

    const year = await postWithSession(
      app,
      hostA,
      '/api/v1/school/academic-years',
      { name: `L3 Year ${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
      admin,
      201,
    );
    const yearId = year.body.academicYear.id as string;
    const grade = await postWithSession(
      app,
      hostA,
      '/api/v1/school/grade-levels',
      {
        code: `L3${String(stamp).slice(-4)}`,
        displayName: 'L3 Grade',
        educationStage: 'JSS',
        sequenceNo: 81,
      },
      admin,
      201,
    );
    const klassA = await postWithSession(
      app,
      hostA,
      '/api/v1/school/classes',
      { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'L3 A' },
      admin,
      201,
    );
    const klassB = await postWithSession(
      app,
      hostA,
      '/api/v1/school/classes',
      { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'L3 B' },
      admin,
      201,
    );
    const classAId = klassA.body.class.id as string;
    const classBId = klassB.body.class.id as string;
    const subject = await postWithSession(
      app,
      hostA,
      '/api/v1/school/subjects',
      { code: `H3${String(stamp).slice(-4)}`, name: 'English' },
      admin,
      201,
    );
    const offering = await postWithSession(
      app,
      hostA,
      '/api/v1/school/class-subject-offerings',
      { classGroupId: classAId, subjectId: subject.body.subject.id },
      admin,
      201,
    );
    const staffList = await agent()
      .get('/api/v1/staff')
      .set('Host', hostA)
      .set('Cookie', admin.cookies)
      .expect(200);
    const assignedStaff = (
      staffList.body.staff as Array<{ id: string; givenName: string }>
    ).find((s) => s.givenName === 'Assigned');
    assert.ok(assignedStaff);
    await postWithSession(
      app,
      hostA,
      '/api/v1/teaching-assignments',
      {
        staffProfileId: assignedStaff.id,
        classSubjectOfferingId: offering.body.offering.id,
        startsOn: '2026-09-01',
      },
      admin,
      201,
    );

    await agent()
      .get('/api/v1/homework')
      .set('Host', hostA)
      .set('Cookie', other.cookies)
      .expect(200)
      .expect((res) => {
        assert.equal((res.body.tasks as unknown[]).length, 0);
      });

    const forbiddenClass = await postWithSession(
      app,
      hostA,
      '/api/v1/homework',
      {
        classGroupId: classBId,
        title: 'Out of scope',
        dueOn: '2026-11-10',
      },
      teacher,
      403,
    );
    assert.equal(forbiddenClass.body.code, 'HOMEWORK_FORBIDDEN');

    const studentDenied = await postWithSession(
      app,
      hostA,
      '/api/v1/homework',
      { classGroupId: classAId, title: 'Student write', dueOn: '2026-11-10' },
      student,
      403,
    );
    assert.equal(studentDenied.body.code, 'ROLE_REQUIRED');
    const parentDenied = await postWithSession(
      app,
      hostA,
      '/api/v1/homework',
      { classGroupId: classAId, title: 'Parent write', dueOn: '2026-11-10' },
      parent,
      403,
    );
    assert.equal(parentDenied.body.code, 'ROLE_REQUIRED');
    const invalid = await postWithSession(
      app,
      hostA,
      '/api/v1/homework',
      { classGroupId: classAId, title: 'x', dueOn: 'not-a-date' },
      teacher,
      403,
    );
    assert.equal(invalid.body.code, 'VALIDATION_ERROR');

    const draft = await postWithSession(
      app,
      hostA,
      '/api/v1/homework',
      {
        classGroupId: classAId,
        title: 'Read chapter 2',
        body: 'Pages 10–14. No answer key.',
        dueOn: '2026-11-14',
      },
      teacher,
      201,
    );
    assert.equal(draft.body.task.published, false);
    const taskId = draft.body.task.id as string;

    await patchWithSession(
      app,
      hostA,
      `/api/v1/homework/${taskId}`,
      { title: 'Read chapter 2 carefully' },
      other,
      403,
    );

    const listed = await agent()
      .get('/api/v1/homework')
      .set('Host', hostA)
      .set('Cookie', teacher.cookies)
      .expect(200);
    assert.equal((listed.body.tasks as Array<{ id: string }>).some((t) => t.id === taskId), true);

    const published = await postWithSession(
      app,
      hostA,
      `/api/v1/homework/${taskId}/publish`,
      {},
      teacher,
      200,
    );
    assert.equal(published.body.task.published, true);

    await postWithSession(
      app,
      hostB,
      `/api/v1/homework/${taskId}/unpublish`,
      {},
      adminB,
      403,
    );
    const schoolB = await agent()
      .get('/api/v1/homework')
      .set('Host', hostB)
      .set('Cookie', adminB.cookies)
      .expect(200);
    assert.equal(
      (schoolB.body.tasks as Array<{ id: string }>).some((t) => t.id === taskId),
      false,
    );

    const unpublished = await postWithSession(
      app,
      hostA,
      `/api/v1/homework/${taskId}/unpublish`,
      {},
      teacher,
      200,
    );
    assert.equal(unpublished.body.task.published, false);

    const portalPublish = await postWithSession(
      app,
      hostA,
      '/api/v1/portal/homework',
      {
        classGroupId: classAId,
        title: 'Quick publish',
        dueOn: '2026-11-15',
      },
      teacher,
      201,
    );
    assert.ok(portalPublish.body.task.id);
    assert.equal(portalPublish.body.task.published, true);
  },
);
