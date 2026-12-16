import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createSchoolAccount, createStaffProfile } from '@myskolos/db';
import { createHttpApp } from '../create-app.js';
import { TEST_ORIGIN, loginSession, postUnsafe, postWithSession, patchWithSession } from './http-helpers.js';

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
const password = 'Perf-E2E-99!';
const adminEmail = `admin.perf.${stamp}@example.test`;
const bursarEmail = `bursar.perf.${stamp}@example.test`;
const teacherEmail = `teacher.perf.${stamp}@example.test`;
const adminBEmail = `admin.b.perf.${stamp}@example.test`;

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
    displayName: 'Performance E2E A',
    slug: `perf-a-${stamp}`,
    primaryHost: `perf-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'Performance E2E B',
    slug: `perf-b-${stamp}`,
    primaryHost: `perf-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  app = await createHttpApp();

  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'Perf Admin A' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'Perf Admin B' },
    201,
  );
  const tenantA = await env.registry.getById(a.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    await createSchoolAccount(client, {
      email: bursarEmail,
      password,
      displayName: 'Perf Bursar',
      roleId: 'bursar',
    });
    const teacher = await createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'Perf Teacher',
      roleId: 'teacher',
    });
    await createStaffProfile(client, teacher.id, {
      givenName: 'Perf',
      familyName: 'Teacher',
      accountId: teacher.id,
    });
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('performance reports: recording default, teacher scope, settings, export, tenant isolation', { timeout: 180000 }, async () => {
  const admin = await loginSession(app, hostA, { email: adminEmail, password });
  const bursar = await loginSession(app, hostA, { email: bursarEmail, password });
  const teacher = await loginSession(app, hostA, { email: teacherEmail, password });
  const adminB = await loginSession(app, hostB, { email: adminBEmail, password });

  const year = await postWithSession(
    app,
    hostA,
    '/api/v1/school/academic-years',
    { name: `Perf ${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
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
      name: 'First Term',
      startsOn: '2026-09-01',
      endsOn: '2026-12-15',
      sequenceNo: 1,
    },
    admin,
    201,
  );
  const termId = term.body.academicTerm.id as string;
  await patchWithSession(
    app,
    hostA,
    `/api/v1/school/academic-terms/${termId}`,
    { isCurrent: true },
    admin,
    200,
  );

  const grade = await postWithSession(
    app,
    hostA,
    '/api/v1/school/grade-levels',
    {
      code: `PF${String(stamp).slice(-4)}`,
      displayName: 'JSS 1',
      educationStage: 'JSS',
      sequenceNo: (stamp % 800) + 2,
    },
    admin,
    201,
  );
  const gradeId = grade.body.gradeLevel.id as string;
  const klass = await postWithSession(
    app,
    hostA,
    '/api/v1/school/classes',
    { academicYearId: yearId, gradeLevelId: gradeId, name: 'JSS 1A' },
    admin,
    201,
  );
  const classId = klass.body.class.id as string;
  await postWithSession(
    app,
    hostA,
    '/api/v1/students',
    {
      givenName: 'Reporta',
      familyName: 'Perf',
      dateOfBirth: '2013-06-01',
      academicYearId: yearId,
      classGroupId: classId,
      guardian: {
        givenName: 'Guard',
        familyName: 'Perf',
        relationship: 'mother',
        email: `guard.perf.${stamp}@example.test`,
      },
    },
    admin,
    201,
  );

  const bursarCtx = await request(app.getHttpServer())
    .get('/api/v1/performance/context')
    .set('Host', hostA)
    .set('Cookie', bursar.cookies)
    .expect(403);
  assert.equal(bursarCtx.body.code, 'PERFORMANCE_FORBIDDEN');

  const ctx = await request(app.getHttpServer())
    .get('/api/v1/performance/context')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.equal(ctx.body.admin, true);
  assert.equal(ctx.body.currentTermId, termId);
  assert.equal(ctx.body.attendanceLinePercent, 90);
  assert.equal(ctx.body.subjectPeriodAttendance, false);

  const recording = await request(app.getHttpServer())
    .get(`/api/v1/performance/recording?academicTermId=${termId}&view=school`)
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.ok(Array.isArray(recording.body.snapshot.needsAttention));
  assert.equal(recording.body.snapshot.policyId, 'myskolos.recording-completeness.v1');
  assert.ok(
    (recording.body.snapshot.metricDefinitions as Array<{ id: string }>).some(
      (m) => m.id === 'registers',
    ),
  );
  assert.equal(recording.body.snapshot.registers[0].className, 'JSS 1A');
  assert.equal(recording.body.snapshot.registers[0].students, 1);
  assert.equal(recording.body.snapshot.totalsAgree, true);
  assert.ok(recording.body.snapshot.missingRegisterDays > 0);
  assert.ok(recording.body.snapshot.missingRegisters[0].days > 0);
  assert.ok(Array.isArray(recording.body.snapshot.missingRegisters[0].dates));
  assert.equal(recording.body.snapshot.incompleteReportCards[0].name.includes('Reporta'), true);
  assert.match(recording.body.snapshot.incompleteReportCards[0].missing, /No report card/i);
  assert.ok(
    recording.body.snapshot.needsAttention.some(
      (row: { kind: string }) => row.kind === 'form_teacher',
    ),
  );
  assert.equal(
    recording.body.snapshot.registersTaken + recording.body.snapshot.missingRegisterDays,
    recording.body.snapshot.registerExpected,
  );

  const teachersView = await request(app.getHttpServer())
    .get(`/api/v1/performance/recording?academicTermId=${termId}&view=teachers`)
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.ok(teachersView.body.snapshot.teacherRoleCount >= 1);

  const academic = await request(app.getHttpServer())
    .get(`/api/v1/performance/academic?academicTermId=${termId}`)
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.equal(academic.body.snapshot.classes.length, 0);
  assert.equal(academic.body.snapshot.releasedOnly, true);

  const attendance = await request(app.getHttpServer())
    .get(`/api/v1/performance/attendance?academicTermId=${termId}`)
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.equal(attendance.body.snapshot.attendanceLinePercent, 90);
  assert.ok(attendance.body.snapshot.missingRegisters[0].days > 0);

  const enrolment = await request(app.getHttpServer())
    .get(`/api/v1/performance/enrolment?academicTermId=${termId}`)
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.equal(enrolment.body.snapshot.total, 1);
  assert.equal(enrolment.body.snapshot.levels[0].level, 'JSS 1');
  assert.equal(enrolment.body.snapshot.firstTerm, true);

  const teacherEnrol = await request(app.getHttpServer())
    .get(`/api/v1/performance/enrolment?academicTermId=${termId}`)
    .set('Host', hostA)
    .set('Cookie', teacher.cookies)
    .expect(200);
  assert.equal(teacherEnrol.body.snapshot.total, 0);

  const teacherRecording = await request(app.getHttpServer())
    .get(`/api/v1/performance/recording?academicTermId=${termId}&view=school`)
    .set('Host', hostA)
    .set('Cookie', teacher.cookies)
    .expect(200);
  assert.equal(teacherRecording.body.snapshot.registers.length, 0);
  assert.equal(teacherRecording.body.snapshot.incompleteReportCards.length, 0);

  const unknownHost = await request(app.getHttpServer())
    .get(`/api/v1/performance/recording?academicTermId=${termId}`)
    .set('Host', 'unknown.test.localhost')
    .set('Cookie', admin.cookies);
  assert.ok([401, 403].includes(unknownHost.status));

  await request(app.getHttpServer())
    .get(`/api/v1/performance/recording?academicTermId=${termId}&category=debtor-risk`)
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(403);

  const subject = await postWithSession(
    app,
    hostA,
    '/api/v1/school/subjects',
    { code: `PR${String(stamp).slice(-4)}`, name: 'English' },
    admin,
    201,
  );
  const offering = await postWithSession(
    app,
    hostA,
    '/api/v1/school/class-subject-offerings',
    { classGroupId: classId, subjectId: subject.body.subject.id },
    admin,
    201,
  );
  const staffList = await request(app.getHttpServer())
    .get('/api/v1/staff')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  const assignedStaff = (staffList.body.staff as Array<{ id: string; familyName: string }>).find(
    (s) => s.familyName === 'Teacher',
  );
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
  const assessment = await postWithSession(
    app,
    hostA,
    '/api/v1/assessments',
    {
      classSubjectOfferingId: offering.body.offering.id,
      academicTermId: termId,
      title: 'CA1',
      assessmentType: 'test',
      maxScore: 20,
      status: 'open',
    },
    admin,
    201,
  );
  assert.ok(assessment.body.assessment.id);

  const scored = await request(app.getHttpServer())
    .get(`/api/v1/performance/recording?academicTermId=${termId}&view=school&category=scores`)
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.equal(scored.body.snapshot.category, 'scores');
  assert.equal(scored.body.snapshot.missingRegisters.length, 0);
  assert.ok(scored.body.snapshot.scores.expected >= 1);
  assert.equal(scored.body.snapshot.scores.entered + scored.body.snapshot.scores.missing, scored.body.snapshot.scores.expected);
  assert.ok(
    (scored.body.snapshot.incompleteScores as Array<{ missingCount: number }>).some(
      (row) => row.missingCount >= 1,
    ),
  );
  assert.equal(scored.body.snapshot.totalsAgree, true);

  const teacherScoped = await request(app.getHttpServer())
    .get(`/api/v1/performance/recording?academicTermId=${termId}&view=school`)
    .set('Host', hostA)
    .set('Cookie', teacher.cookies)
    .expect(200);
  assert.equal(teacherScoped.body.snapshot.registers[0].className, 'JSS 1A');
  assert.equal(teacherScoped.body.snapshot.incompleteReportCards[0].admissionNumber.length > 0, true);

  const crossRecording = await request(app.getHttpServer())
    .get(`/api/v1/performance/recording?academicTermId=${termId}`)
    .set('Host', hostB)
    .set('Cookie', adminB.cookies)
    .expect(403);
  assert.equal(crossRecording.body.code, 'TERM_NOT_FOUND');

  await patchWithSession(
    app,
    hostA,
    '/api/v1/performance/settings',
    { attendanceLinePercent: 88 },
    teacher,
    403,
  );
  await patchWithSession(
    app,
    hostA,
    '/api/v1/performance/settings',
    { attendanceLinePercent: 49 },
    admin,
    403,
  );
  const settings = await patchWithSession(
    app,
    hostA,
    '/api/v1/performance/settings',
    { attendanceLinePercent: 88 },
    admin,
    200,
  );
  assert.equal(settings.body.attendanceLinePercent, 88);
  assert.equal(settings.body.subjectPeriodAttendance, false);

  const offOfferings = await request(app.getHttpServer())
    .get('/api/v1/attendance/subject-period/offerings')
    .set('Host', hostA)
    .set('Cookie', teacher.cookies)
    .expect(200);
  assert.equal(offOfferings.body.enabled, false);
  assert.equal(offOfferings.body.offerings.length, 0);

  const periodOn = await patchWithSession(
    app,
    hostA,
    '/api/v1/performance/settings',
    { subjectPeriodAttendance: true },
    admin,
    200,
  );
  assert.equal(periodOn.body.subjectPeriodAttendance, true);
  assert.equal(periodOn.body.attendanceLinePercent, 88);

  const onOfferings = await request(app.getHttpServer())
    .get('/api/v1/attendance/subject-period/offerings')
    .set('Host', hostA)
    .set('Cookie', teacher.cookies)
    .expect(200);
  assert.equal(onOfferings.body.enabled, true);

  const csv = await request(app.getHttpServer())
    .get(`/api/v1/performance/export?academicTermId=${termId}&tab=enrolment&format=csv`)
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.match(String(csv.headers['content-disposition']), /attachment/i);
  assert.match(String(csv.text), /JSS 1/);

  const xls = await request(app.getHttpServer())
    .get(`/api/v1/performance/export?academicTermId=${termId}&tab=attendance&format=excel`)
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.match(String(xls.headers['content-type']), /excel/i);

  const pdf = await request(app.getHttpServer())
    .get(`/api/v1/performance/export?academicTermId=${termId}&tab=recording&format=pdf`)
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.equal(String(pdf.headers['content-type']), 'application/pdf');
  assert.match(String(pdf.headers['content-disposition']), /attachment/i);

  const cross = await request(app.getHttpServer())
    .get(`/api/v1/performance/enrolment?academicTermId=${termId}`)
    .set('Host', hostB)
    .set('Cookie', adminB.cookies)
    .expect(403);
  assert.equal(cross.body.code, 'TERM_NOT_FOUND');
});

test('performance custom report: allowlisted fields, admin build, teacher denied', { timeout: 120000 }, async () => {
  const admin = await loginSession(app, hostA, { email: adminEmail, password });
  const teacher = await loginSession(app, hostA, { email: teacherEmail, password });

  const year = await postWithSession(
    app,
    hostA,
    '/api/v1/school/academic-years',
    { name: `Custom ${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
    admin,
    201,
  );
  const yearId = year.body.academicYear.id as string;

  const fields = await request(app.getHttpServer())
    .get('/api/v1/performance/custom/fields')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.ok(Array.isArray(fields.body.fields?.attendance_enrolment));
  assert.equal(fields.body.fields.attendance_enrolment.includes('studentName'), true);
  assert.equal(fields.body.fields.attendance_enrolment.includes('behaviourNarrative'), false);

  const built = await postWithSession(
    app,
    hostA,
    '/api/v1/performance/custom/build',
    {
      template: 'attendance_enrolment',
      fields: ['studentName', 'className'],
      academicYearId: yearId,
    },
    admin,
    200,
  );
  assert.ok(Array.isArray(built.body.report?.rows));

  const teacherDenied = await postWithSession(
    app,
    hostA,
    '/api/v1/performance/custom/build',
    {
      template: 'attendance_enrolment',
      fields: ['studentName'],
      academicYearId: yearId,
    },
    teacher,
    403,
  );
  assert.equal(teacherDenied.body.code, 'ROLE_REQUIRED');
});
