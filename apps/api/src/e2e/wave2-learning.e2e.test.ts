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
const stamp = Date.now();
const password = 'Wave2-E2E-99!';
const adminEmail = `admin.w2.${stamp}@example.test`;
const adminBEmail = `admin.w2b.${stamp}@example.test`;
const teacherEmail = `teach.w2.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'Wave2 E2E A',
    slug: `w2-a-${stamp}`,
    primaryHost: `w2-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'Wave2 E2E B',
    slug: `w2-b-${stamp}`,
    primaryHost: `w2-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'Wave2 Admin' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'Wave2 Admin B' },
    201,
  );
  const tenantA = await env.registry.getById(a.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    const teacher = await createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'Wave2 Teacher',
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

test('Wave 2: timetable allocation, weighted results, comments, templates, transcript', { timeout: 180000 }, async () => {
  const admin = await loginSession(app, hostA, { email: adminEmail, password });
  const adminB = await loginSession(app, hostB, { email: adminBEmail, password });
  const teacher = await loginSession(app, hostA, { email: teacherEmail, password });
  const agent = () => request(app.getHttpServer());

  const year = await postWithSession(
    app,
    hostA,
    '/api/v1/school/academic-years',
    { name: `Wave2 Year ${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
    admin,
    201,
  );
  const yearId = year.body.academicYear.id as string;
  const term = await postWithSession(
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
  const termId = term.body.academicTerm.id as string;
  const grade = await postWithSession(
    app,
    hostA,
    '/api/v1/school/grade-levels',
    {
      code: `W2${String(stamp).slice(-4)}`,
      displayName: 'Wave2 Grade',
      educationStage: 'JSS',
      sequenceNo: 62,
    },
    admin,
    201,
  );
  const klassA = await postWithSession(
    app,
    hostA,
    '/api/v1/school/classes',
    { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'Wave 2A' },
    admin,
    201,
  );
  const klassB = await postWithSession(
    app,
    hostA,
    '/api/v1/school/classes',
    { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'Wave 2B' },
    admin,
    201,
  );
  const classAId = klassA.body.class.id as string;
  const classBId = klassB.body.class.id as string;
  const subject = await postWithSession(
    app,
    hostA,
    '/api/v1/school/subjects',
    { code: `W2${String(stamp).slice(-4)}`, name: 'Mathematics' },
    admin,
    201,
  );
  const subjectId = subject.body.subject.id as string;
  const offering = await postWithSession(
    app,
    hostA,
    '/api/v1/school/class-subject-offerings',
    { classGroupId: classAId, subjectId },
    admin,
    201,
  );

  const student = await postWithSession(
    app,
    hostA,
    '/api/v1/students',
    {
      academicYearId: yearId,
      classGroupId: classAId,
      givenName: 'Kemi',
      familyName: 'Learn',
      dateOfBirth: '2014-02-02',
      guardian: {
        givenName: 'Bola',
        familyName: 'Learn',
        relationship: 'mother',
      },
    },
    admin,
    201,
  );
  const studentId = student.body.student.id as string;

  const staffList = await agent()
    .get('/api/v1/staff')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  const staffProfile = (staffList.body.staff as Array<{ id: string; familyName: string }>).find(
    (s) => s.familyName === 'Teacher',
  );
  assert.ok(staffProfile);

  await putWithSession(
    app,
    hostA,
    '/api/v1/timesheet/bell-schedule',
    {
      weekDays: [1, 2, 3, 4, 5],
      periods: [
        { name: 'Period 1', kind: 'lesson', startsAt: '08:00', endsAt: '08:40' },
        { name: 'Break', kind: 'break', startsAt: '08:40', endsAt: '09:00' },
      ],
    },
    admin,
    200,
  );
  const bell = await agent()
    .get('/api/v1/timesheet/bell-schedule')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  const periodId = (bell.body.schedule.periods as Array<{ id: string; kind: string }>).find(
    (p) => p.kind === 'lesson',
  )?.id;
  assert.ok(periodId);

  const room = await postWithSession(
    app,
    hostA,
    '/api/v1/timesheet/rooms',
    { name: 'Lab 1', code: `L1${String(stamp).slice(-4)}` },
    admin,
    201,
  );
  const roomId = room.body.room.id as string;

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
      staffProfileId: staffProfile.id,
      roomId,
    },
    admin,
    200,
  );
  const clash = await putWithSession(
    app,
    hostA,
    `/api/v1/timesheet/timetable/${ttB.body.timetable.id}/slots`,
    {
      bellPeriodId: periodId,
      weekday: 1,
      staffProfileId: staffProfile.id,
    },
    admin,
    403,
  );
  assert.equal(clash.body.code, 'TIMETABLE_TEACHER_CLASH');

  const published = await postWithSession(
    app,
    hostA,
    `/api/v1/timesheet/timetable/${ttA.body.timetable.id}/publish`,
    {},
    admin,
    200,
  );
  assert.equal(published.body.timetable.status, 'published');

  const bRooms = await agent()
    .get('/api/v1/timesheet/rooms')
    .set('Host', hostB)
    .set('Cookie', adminB.cookies)
    .expect(200);
  assert.equal((bRooms.body.rooms as unknown[]).length, 0);

  const assessment = await postWithSession(
    app,
    hostA,
    '/api/v1/assessments',
    {
      classSubjectOfferingId: offering.body.offering.id,
      academicTermId: termId,
      title: 'CA1',
      assessmentType: 'test',
      maxScore: 40,
      weight: 40,
      status: 'open',
    },
    admin,
    201,
  );
  await postWithSession(
    app,
    hostA,
    '/api/v1/assessments',
    {
      classSubjectOfferingId: offering.body.offering.id,
      academicTermId: termId,
      title: 'Exam',
      assessmentType: 'exam',
      maxScore: 60,
      weight: 60,
      status: 'open',
    },
    admin,
    201,
  );
  const examList = await agent()
    .get(
      `/api/v1/assessments?offeringId=${offering.body.offering.id}&academicTermId=${termId}`,
    )
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  const exam = (examList.body.assessments as Array<{ id: string; title: string }>).find(
    (a) => a.title === 'Exam',
  );
  assert.ok(exam);

  await putWithSession(
    app,
    hostA,
    `/api/v1/assessments/${assessment.body.assessment.id}/scores`,
    { records: [{ studentId, score: 20 }] },
    admin,
    200,
  );
  await putWithSession(
    app,
    hostA,
    `/api/v1/assessments/${exam.id}/scores`,
    { records: [{ studentId, score: 30 }] },
    admin,
    200,
  );

  const drafts = await postWithSession(
    app,
    hostA,
    '/api/v1/results/drafts',
    { classSubjectOfferingId: offering.body.offering.id, academicTermId: termId },
    admin,
    201,
  );
  const snap = drafts.body.snapshots[0];
  assert.equal(snap.completeness, 'complete');
  assert.equal(snap.payload.termTotal, 50);
  assert.equal(snap.payload.aggregatesAvailable, true);

  const commented = await patchWithSession(
    app,
    hostA,
    `/api/v1/results/${snap.id}/comment`,
    { commentText: 'Works steadily and should keep practising algebra.' },
    admin,
    200,
  );
  assert.match(String(commented.body.snapshot.commentText), /algebra/);

  await postWithSession(app, hostA, `/api/v1/results/${snap.id}/finalize`, {}, admin, 200);
  await postWithSession(app, hostA, `/api/v1/results/${snap.id}/publish`, {}, admin, 200);

  const tmpl = await postWithSession(
    app,
    hostA,
    '/api/v1/documents/templates',
    {
      kind: 'transcript',
      name: 'Year transcript',
      headerText: 'Wave2 College',
      footerText: 'School-local copy',
      isActive: true,
    },
    admin,
    201,
  );
  assert.equal(tmpl.body.template.kind, 'transcript');

  await postWithSession(
    app,
    hostA,
    '/api/v1/results/transcripts',
    { studentId, academicYearId: yearId, commentText: 'Promoted on school-local record.' },
    teacher,
    403,
  );
  const transcript = await postWithSession(
    app,
    hostA,
    '/api/v1/results/transcripts',
    { studentId, academicYearId: yearId, commentText: 'Promoted on school-local record.' },
    admin,
    201,
  );
  assert.equal(transcript.body.transcript.studentId, studentId);

  const pdf = await agent()
    .get(`/api/v1/results/transcripts/${transcript.body.transcript.id}/pdf`)
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.match(String(pdf.headers['content-type']), /pdf/);
  assert.ok(Buffer.isBuffer(pdf.body) || pdf.text.startsWith('%PDF') || pdf.body.length > 8);

  await postWithSession(
    app,
    hostB,
    '/api/v1/results/transcripts',
    { studentId, academicYearId: yearId },
    adminB,
    403,
  );
});
