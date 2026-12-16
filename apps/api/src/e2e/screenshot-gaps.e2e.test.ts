import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createSchoolAccount, createStaffProfile, resetFileScannerForTests } from '@myskolos/db';
import { createHttpApp } from '../create-app.js';
import { TEST_ORIGIN, loginSession, postUnsafe, postWithSession } from './http-helpers.js';

function loadDotEnv(): void {
  for (const file of [resolve(process.cwd(), '../../.env'), resolve(process.cwd(), '.env')]) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const i = t.indexOf('=');
      if (i < 0) continue;
      const k = t.slice(0, i);
      if (!(k in process.env)) process.env[k] = t.slice(i + 1);
    }
  }
}

let app: INestApplication;
let env: TestEnv;
let host: string;
const stamp = Date.now();
const password = 'Gap-E2E-Pass-99!';
const adminEmail = `admin.gap.${stamp}@example.test`;
const teacherEmail = `teach.gap.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  process.env.FILE_SCANNER = 'test_fixture';
  resetFileScannerForTests();
  env = await createTestEnv();
  const school = await env.provisioner.provision({
    displayName: 'Gap school',
    slug: `gap-${stamp}`,
    primaryHost: `gap-${stamp}.test.localhost`,
  });
  host = school.primaryHost;
  app = await createHttpApp();
  await postUnsafe(
    app,
    host,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'Gap Admin' },
    201,
  );
  const tenant = await env.registry.getById(school.id);
  assert.ok(tenant);
  await env.connections.withTenantClient(tenant, async (client) => {
    const teacher = await createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'Gap Teacher',
      roleId: 'teacher',
    });
    await createStaffProfile(client, teacher.id, {
      givenName: 'Gap',
      familyName: 'Teacher',
      accountId: teacher.id,
    });
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('screenshot gaps: catalogues, absence csv, roles, class sheet, student login, homework file', { timeout: 180000 }, async () => {
  const admin = await loginSession(app, host, { email: adminEmail, password });
  const teacher = await loginSession(app, host, { email: teacherEmail, password });
  const agent = () => request(app.getHttpServer());

  const teacherDept = await postWithSession(
    app, host, '/api/v1/staff/catalogues/departments', { name: 'Science' }, teacher, 403,
  );
  assert.equal(teacherDept.body.code, 'ROLE_REQUIRED');

  const dept = await postWithSession(
    app, host, '/api/v1/staff/catalogues/departments', { name: `Science ${stamp}` }, admin, 201,
  );
  assert.ok(dept.body.department.id);

  const type = await postWithSession(
    app, host, '/api/v1/staff/catalogues/employment-types',
    { code: `ft${String(stamp).slice(-6)}`, name: 'Full time' }, admin, 201,
  );
  const group = await postWithSession(
    app, host, '/api/v1/staff/catalogues/groups', { name: `Year team ${stamp}` }, admin, 201,
  );
  const staff = await agent().get('/api/v1/staff').set('Host', host).set('Cookie', admin.cookies).expect(200);
  const profile = (staff.body.staff as Array<{ id: string; givenName: string }>).find((s) => s.givenName === 'Gap');
  assert.ok(profile);
  const placed = await postWithSession(
    app, host, '/api/v1/staff/catalogues/assignments',
    {
      staffProfileId: profile.id,
      departmentId: dept.body.department.id,
      employmentTypeId: type.body.employmentType.id,
      groupIds: [group.body.group.id],
    },
    admin,
    200,
  );
  assert.equal(placed.body.assignment.departmentId, dept.body.department.id);

  await agent()
    .get('/api/v1/attendance/analytics/absence-reasons.csv?from=2026-01-01&to=2026-01-31')
    .set('Host', host)
    .expect(401);
  const csvDenied = await agent()
    .get('/api/v1/attendance/analytics/absence-reasons.csv?from=2026-01-01&to=2026-01-31')
    .set('Host', host)
    .set('Cookie', teacher.cookies)
    .expect(403);
  assert.equal(csvDenied.body.code, 'ROLE_REQUIRED');
  const csv = await agent()
    .get('/api/v1/attendance/analytics/absence-reasons.csv?from=2026-01-01&to=2026-01-31')
    .set('Host', host)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.match(String(csv.text), /reason,count/);
  assert.doesNotMatch(String(csv.text), /admission/i);

  const rolesDenied = await agent()
    .get('/api/v1/school/control-centre/roles')
    .set('Host', host)
    .set('Cookie', teacher.cookies)
    .expect(403);
  assert.equal(rolesDenied.body.code, 'ROLE_REQUIRED');
  const roles = await agent()
    .get('/api/v1/school/control-centre/roles')
    .set('Host', host)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.ok((roles.body.roles as Array<{ id: string }>).some((r) => r.id === 'school_admin'));

  const auditDenied = await agent()
    .get('/api/v1/school/control-centre/audit-events?actorAccountId=00000000-0000-4000-8000-000000000001')
    .set('Host', host)
    .set('Cookie', teacher.cookies)
    .expect(403);
  assert.equal(auditDenied.body.code, 'AUDIT_FORBIDDEN');

  const sheetDenied = await agent()
    .get('/api/v1/students/class-assignment')
    .set('Host', host)
    .expect(401);
  const sheet = await agent()
    .get('/api/v1/students/class-assignment')
    .set('Host', host)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.ok(Array.isArray(sheet.body.rows));

  const loginsDenied = await agent()
    .get('/api/v1/students/portal-accounts')
    .set('Host', host)
    .set('Cookie', teacher.cookies)
    .expect(403);
  assert.equal(loginsDenied.body.code, 'PORTAL_ADMIN_REQUIRED');
  const logins = await agent()
    .get('/api/v1/students/portal-accounts')
    .set('Host', host)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.ok(Array.isArray(logins.body.accounts));

  const year = await postWithSession(
    app, host, '/api/v1/school/academic-years',
    { name: `Gap ${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' }, admin, 201,
  );
  const grade = await postWithSession(
    app, host, '/api/v1/school/grade-levels',
    { code: `G${String(stamp).slice(-4)}`, displayName: 'Gap grade', educationStage: 'JSS', sequenceNo: 91 },
    admin, 201,
  );
  const klass = await postWithSession(
    app, host, '/api/v1/school/classes',
    { academicYearId: year.body.academicYear.id, gradeLevelId: grade.body.gradeLevel.id, name: 'Gap A' },
    admin, 201,
  );
  const badPriority = await postWithSession(
    app, host, '/api/v1/homework',
    { classGroupId: klass.body.class.id, title: 'Bad priority', dueOn: '2026-11-01', priority: 'urgent', publish: false },
    admin, 403,
  );
  assert.equal(badPriority.body.code, 'VALIDATION_ERROR');
  const task = await postWithSession(
    app, host, '/api/v1/homework',
    { classGroupId: klass.body.class.id, title: 'Chapter 4', dueOn: '2026-11-01', priority: 'medium', publish: false },
    admin, 201,
  );
  assert.equal(task.body.task.priority, 'medium');
  const rejected = await agent()
    .post(`/api/v1/homework/${task.body.task.id}/attachment`)
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', admin.cookies)
    .set('x-csrf-token', admin.csrfToken)
    .attach('file', Buffer.from('not a pdf'), { filename: 'notes.docx', contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
    .expect(403);
  assert.equal(rejected.body.code, 'FILE_TYPE_REJECTED');
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
  const accepted = await agent()
    .post(`/api/v1/homework/${task.body.task.id}/attachment`)
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', admin.cookies)
    .set('x-csrf-token', admin.csrfToken)
    .attach('file', pdf, { filename: 'sheet.pdf', contentType: 'application/pdf' })
    .expect(201);
  assert.equal(accepted.body.task.attachments.length, 1);
  const outsider = await postWithSession(
    app, host, '/api/v1/homework',
    {
      classGroupId: klass.body.class.id,
      title: 'Wrong pupil',
      dueOn: '2026-11-02',
      priority: 'low',
      publish: false,
      studentIds: ['00000000-0000-4000-8000-000000000099'],
    },
    admin,
    403,
  );
  assert.equal(outsider.body.code, 'VALIDATION_ERROR');
  const teacherSheet = await agent()
    .get('/api/v1/students/class-assignment')
    .set('Host', host)
    .set('Cookie', teacher.cookies)
    .expect(200);
  assert.deepEqual(teacherSheet.body.rows, []);
});
