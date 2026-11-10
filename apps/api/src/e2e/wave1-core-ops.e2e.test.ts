import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { attendanceCalendarToday, createSchoolAccount, createStaffProfile } from '@myskolos/db';
import { createHttpApp } from '../create-app.js';
import {
  TEST_ORIGIN,
  loginSession,
  postUnsafe,
  postWithSession,
  putWithSession,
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
let tenantId: string;
const stamp = Date.now();
const password = 'Wave1-E2E-99!';
const adminEmail = `admin.w1.${stamp}@example.test`;
const teacherEmail = `teach.w1.${stamp}@example.test`;
const adminBEmail = `admin.w1b.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  process.env.FILE_SCANNER = 'test_fixture';
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'Wave1 E2E A',
    slug: `w1-a-${stamp}`,
    primaryHost: `w1-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'Wave1 E2E B',
    slug: `w1-b-${stamp}`,
    primaryHost: `w1-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  tenantId = a.id;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'Wave1 Admin' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'Wave1 Admin B' },
    201,
  );
  const tenantA = await env.registry.getById(tenantId);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    const teacher = await createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'Wave1 Teacher',
      roleId: 'teacher',
    });
    await createStaffProfile(client, teacher.id, {
      givenName: 'Wave',
      familyName: 'Teacher',
      accountId: teacher.id,
    });
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('Wave 1: waitlist, admission docs, transfers, mapped imports, period attendance', { timeout: 180000 }, async () => {
  const admin = await loginSession(app, hostA, { email: adminEmail, password });
  const teacher = await loginSession(app, hostA, { email: teacherEmail, password });
  const adminB = await loginSession(app, hostB, { email: adminBEmail, password });
  const agent = () => request(app.getHttpServer());

  const year = await postWithSession(
    app,
    hostA,
    '/api/v1/school/academic-years',
    { name: `Wave Year ${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
    admin,
    201,
  );
  const yearId = year.body.academicYear.id as string;
  const grade = await postWithSession(
    app,
    hostA,
    '/api/v1/school/grade-levels',
    {
      code: `W1${String(stamp).slice(-4)}`,
      displayName: 'Wave Grade',
      educationStage: 'JSS',
      sequenceNo: 61,
    },
    admin,
    201,
  );
  const klassA = await postWithSession(
    app,
    hostA,
    '/api/v1/school/classes',
    { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'Wave 1A' },
    admin,
    201,
  );
  const klassB = await postWithSession(
    app,
    hostA,
    '/api/v1/school/classes',
    { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'Wave 1B' },
    admin,
    201,
  );
  const classAId = klassA.body.class.id as string;
  const classBId = klassB.body.class.id as string;

  const created = await postWithSession(
    app,
    hostA,
    '/api/v1/admissions/applications',
    {
      academicYearId: yearId,
      givenName: 'Ada',
      familyName: 'Waitlist',
      dateOfBirth: '2014-04-12',
      guardian: {
        givenName: 'Ngozi',
        familyName: 'Waitlist',
        relationship: 'mother',
        email: `ngozi.w1.${stamp}@example.test`,
      },
    },
    admin,
    201,
  );
  const applicationId = created.body.application.id as string;

  await postWithSession(
    app,
    hostA,
    `/api/v1/admissions/applications/${applicationId}/decision`,
    { decision: 'waitlist' },
    teacher,
    403,
  );

  const waitlisted = await postWithSession(
    app,
    hostA,
    `/api/v1/admissions/applications/${applicationId}/decision`,
    { decision: 'waitlist' },
    admin,
    200,
  );
  assert.equal(waitlisted.body.application.status, 'waitlisted');

  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
  const uploadDoc = await agent()
    .post(`/api/v1/admissions/applications/${applicationId}/documents`)
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', admin.cookies)
    .set('x-csrf-token', admin.csrfToken)
    .field('title', 'Birth certificate')
    .attach('file', pdf, { filename: 'birth.pdf', contentType: 'application/pdf' })
    .expect(201);
  assert.equal(uploadDoc.body.document.ownerType, 'application');
  assert.equal(uploadDoc.body.document.category, 'admission');

  await postWithSession(
    app,
    hostA,
    `/api/v1/admissions/applications/${applicationId}/decision`,
    { decision: 'offer' },
    admin,
    200,
  );
  await postWithSession(
    app,
    hostA,
    `/api/v1/admissions/applications/${applicationId}/decision`,
    { decision: 'accept' },
    admin,
    200,
  );
  const enrolled = await postWithSession(
    app,
    hostA,
    `/api/v1/admissions/applications/${applicationId}/enrol`,
    { classGroupId: classAId },
    admin,
    201,
  );
  const studentId = enrolled.body.student.id as string;

  const moved = await postWithSession(
    app,
    hostA,
    `/api/v1/students/${studentId}/transfer-class`,
    { transferredOn: '2026-11-05', newClassGroupId: classBId },
    admin,
    200,
  );
  assert.equal(moved.body.student.className, 'Wave 1B');

  const direct = await postWithSession(
    app,
    hostA,
    '/api/v1/students',
    {
      academicYearId: yearId,
      classGroupId: classAId,
      givenName: 'Chidi',
      familyName: 'Outbound',
      dateOfBirth: '2013-01-09',
      guardian: {
        givenName: 'Ife',
        familyName: 'Outbound',
        relationship: 'father',
      },
    },
    admin,
    201,
  );
  const outId = direct.body.student.id as string;
  const out = await postWithSession(
    app,
    hostA,
    `/api/v1/students/${outId}/transfer-out`,
    {
      transferredOn: '2026-11-05',
      destination: 'Neighbour College',
      reason: 'Family relocation',
    },
    admin,
    200,
  );
  assert.equal(out.body.student.status, 'transferred');

  const mappedCsv = [
    'ColA,ColB,ColC,ColD,ColE,ColF,ColG,ColH',
    'Ifeoma,Mapped,2014-06-01,Wave Year ' + stamp + ',Wave 1A,Ngozi,Mapped,mother',
  ].join('\n');
  const mappedUpload = await agent()
    .post('/api/v1/imports')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', admin.cookies)
    .set('x-csrf-token', admin.csrfToken)
    .field('entityType', 'students')
    .attach('file', Buffer.from(mappedCsv), { filename: 'mapped.csv', contentType: 'text/csv' })
    .expect(201);
  assert.equal(mappedUpload.body.job.needsMapping, true);
  const jobId = mappedUpload.body.job.id as string;
  const mapped = await postWithSession(
    app,
    hostA,
    `/api/v1/imports/${jobId}/mapping`,
    {
      mapping: {
        given_name: 'ColA',
        family_name: 'ColB',
        date_of_birth: 'ColC',
        academic_year_name: 'ColD',
        class_name: 'ColE',
        guardian_given_name: 'ColF',
        guardian_family_name: 'ColG',
        guardian_relationship: 'ColH',
      },
    },
    admin,
    200,
  );
  assert.equal(mapped.body.job.canCommit, true);
  const committed = await postWithSession(
    app,
    hostA,
    `/api/v1/imports/${jobId}/commit`,
    { idempotencyKey: `wave1-${jobId}-commit` },
    admin,
    200,
  );
  assert.equal(committed.body.job.createdCount, 1);

  const teacherCsv = 'given_name,family_name,job_title\nKemi,Staffimport,Mathematics\n';
  const teacherUpload = await agent()
    .post('/api/v1/imports')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', admin.cookies)
    .set('x-csrf-token', admin.csrfToken)
    .field('entityType', 'teachers')
    .attach('file', Buffer.from(teacherCsv), { filename: 'teachers.csv', contentType: 'text/csv' })
    .expect(201);
  assert.equal(teacherUpload.body.job.canCommit, true);
  await postWithSession(
    app,
    hostA,
    `/api/v1/imports/${teacherUpload.body.job.id}/commit`,
    { idempotencyKey: `wave1-teach-${teacherUpload.body.job.id}` },
    admin,
    200,
  );

  const bImport = await agent()
    .get(`/api/v1/imports/${jobId}`)
    .set('Host', hostB)
    .set('Cookie', adminB.cookies)
    .expect(403);
  assert.ok(bImport.body.code);

  const subject = await postWithSession(
    app,
    hostA,
    '/api/v1/school/subjects',
    { code: `W1S${String(stamp).slice(-3)}`, name: 'Wave Science' },
    admin,
    201,
  );
  const offering = await postWithSession(
    app,
    hostA,
    '/api/v1/school/class-subject-offerings',
    { classGroupId: classBId, subjectId: subject.body.subject.id },
    admin,
    201,
  );
  const staffList = await agent()
    .get('/api/v1/staff')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  const teacherStaff = (staffList.body.staff as Array<{ id: string; familyName: string }>).find(
    (s) => s.familyName === 'Teacher',
  );
  assert.ok(teacherStaff);
  await postWithSession(
    app,
    hostA,
    '/api/v1/teaching-assignments',
    {
      staffProfileId: teacherStaff.id,
      classSubjectOfferingId: offering.body.offering.id,
      startsOn: '2026-09-01',
    },
    admin,
    201,
  );
  await patchWithSession(
    app,
    hostA,
    '/api/v1/performance/settings',
    { subjectPeriodAttendance: true },
    admin,
    200,
  );
  const offerings = await agent()
    .get('/api/v1/attendance/subject-period/offerings')
    .set('Host', hostA)
    .set('Cookie', teacher.cookies)
    .expect(200);
  assert.equal(offerings.body.enabled, true);
  assert.ok(offerings.body.offerings.length >= 1);
  const saved = await putWithSession(
    app,
    hostA,
    '/api/v1/attendance/subject-period/sessions',
    {
      offeringId: offering.body.offering.id,
      date: attendanceCalendarToday(),
      records: [{ studentId, status: 'present' }],
    },
    teacher,
    200,
  );
  assert.equal(saved.body.register.pupils[0].status, 'present');

  const crossApp = await agent()
    .get(`/api/v1/admissions/applications/${applicationId}`)
    .set('Host', hostB)
    .set('Cookie', adminB.cookies)
    .expect(403);
  assert.ok(crossApp.body.code);
});
