import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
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
const password = 'L4-Cbt-E2E-99!';
const adminEmail = `admin.l4.${stamp}@example.test`;
const adminBEmail = `admin.l4b.${stamp}@example.test`;
const studentEmail = `student.l4.${stamp}@example.test`;
const parentEmail = `parent.l4.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'L4 Cbt A',
    slug: `l4-a-${stamp}`,
    primaryHost: `l4-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'L4 Cbt B',
    slug: `l4-b-${stamp}`,
    primaryHost: `l4-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'L4 Admin' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'L4 Admin B' },
    201,
  );
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test(
  'L4 CBT: schedule, sit, autosave, score, reconnect, isolation',
  { timeout: 180000 },
  async () => {
    const admin = await loginSession(app, hostA, { email: adminEmail, password });
    const adminB = await loginSession(app, hostB, { email: adminBEmail, password });
    const agent = () => request(app.getHttpServer());

    await agent().get('/api/v1/cbt/exams').set('Host', hostA).expect(401);

    const year = await postWithSession(
      app,
      hostA,
      '/api/v1/school/academic-years',
      { name: `L4 Year ${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
      admin,
      201,
    );
    const yearId = year.body.academicYear.id as string;
    const grade = await postWithSession(
      app,
      hostA,
      '/api/v1/school/grade-levels',
      {
        code: `L4${String(stamp).slice(-4)}`,
        displayName: 'L4 Grade',
        educationStage: 'JSS',
        sequenceNo: 82,
      },
      admin,
      201,
    );
    const klass = await postWithSession(
      app,
      hostA,
      '/api/v1/school/classes',
      { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'L4 A' },
      admin,
      201,
    );
    const classId = klass.body.class.id as string;
    const subject = await postWithSession(
      app,
      hostA,
      '/api/v1/school/subjects',
      { code: `C4${String(stamp).slice(-4)}`, name: 'CBT English' },
      admin,
      201,
    );
    const subjectId = subject.body.subject.id as string;
    const question = await postWithSession(
      app,
      hostA,
      '/api/v1/question-archive',
      {
        classGroupId: classId,
        subjectId,
        topic: 'Nouns',
        stem: 'Which is a noun?',
        optionA: 'Quickly',
        optionB: 'School',
        optionC: 'Blue',
        optionD: 'Run',
        correctOption: 'B',
      },
      admin,
      201,
    );
    const questionId = question.body.question.id as string;
    await request(app.getHttpServer())
      .patch(`/api/v1/question-archive/${questionId}/status`)
      .set('Host', hostA)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrfToken)
      .send({ status: 'approved' })
      .expect(200);
    const paper = await postWithSession(
      app,
      hostA,
      '/api/v1/exam-papers',
      {
        classGroupId: classId,
        subjectId,
        academicYearId: yearId,
        title: 'L4 Paper',
        timeAllowedMinutes: 30,
      },
      admin,
      201,
    );
    const paperId = paper.body.paper.id as string;
    await postWithSession(
      app,
      hostA,
      `/api/v1/exam-papers/${paperId}/questions`,
      { questionId, marks: 2 },
      admin,
      201,
    );
    await postWithSession(app, hostA, `/api/v1/exam-papers/${paperId}/finalize`, {}, admin, 201);

    const studentRow = await postWithSession(
      app,
      hostA,
      '/api/v1/students',
      {
        academicYearId: yearId,
        classGroupId: classId,
        givenName: 'Ada',
        familyName: `Cbt${stamp}`,
        dateOfBirth: '2014-01-02',
        guardian: {
          givenName: 'Ife',
          familyName: `Cbt${stamp}`,
          relationship: 'mother',
          email: parentEmail,
        },
      },
      admin,
      201,
    );
    const studentId = studentRow.body.student.id as string;
    await postWithSession(
      app,
      hostA,
      '/api/v1/portal/access/student',
      {
        studentId,
        email: studentEmail,
        password,
        displayName: 'Ada CBT',
      },
      admin,
      201,
    );

    const startsAt = new Date(Date.now() - 60_000).toISOString();
    const endsAt = new Date(Date.now() + 60 * 60_000).toISOString();
    const created = await postWithSession(
      app,
      hostA,
      '/api/v1/cbt/exams',
      { examPaperId: paperId, startsAt, endsAt, durationMinutes: 30 },
      admin,
      201,
    );
    assert.equal(created.body.exam.status, 'draft');
    const examId = created.body.exam.id as string;
    const published = await postWithSession(
      app,
      hostA,
      `/api/v1/cbt/exams/${examId}/publish`,
      {},
      admin,
      200,
    );
    assert.equal(published.body.exam.status, 'published');

    const student = await loginSession(app, hostA, { email: studentEmail, password });
    const staffStart = await postWithSession(
      app,
      hostA,
      `/api/v1/cbt/exams/${examId}/start`,
      {},
      admin,
      403,
    );
    assert.equal(staffStart.body.code, 'ROLE_REQUIRED');

    const started = await postWithSession(
      app,
      hostA,
      `/api/v1/cbt/exams/${examId}/start`,
      {},
      student,
      200,
    );
    const attemptId = started.body.attempt.id as string;
    assert.equal(started.body.attempt.status, 'in_progress');
    assert.equal(started.body.attempt.questions[0].correctOption, undefined);
    assert.ok(started.body.attempt.remainingSeconds > 0);

    const resumed = await postWithSession(
      app,
      hostA,
      `/api/v1/cbt/exams/${examId}/start`,
      {},
      student,
      200,
    );
    assert.equal(resumed.body.attempt.id, attemptId);

    await putWithSession(
      app,
      hostA,
      `/api/v1/cbt/attempts/${attemptId}/answers`,
      { answers: [{ questionId, selectedOption: 'B' }] },
      student,
      200,
    );
    const submitted = await postWithSession(
      app,
      hostA,
      `/api/v1/cbt/attempts/${attemptId}/submit`,
      {},
      student,
      200,
    );
    assert.equal(submitted.body.attempt.status, 'submitted');
    assert.equal(submitted.body.attempt.score, 2);
    assert.equal(submitted.body.attempt.questions[0].correctOption, 'B');

    const dup = await postWithSession(
      app,
      hostA,
      `/api/v1/cbt/attempts/${attemptId}/submit`,
      {},
      student,
      403,
    );
    assert.equal(dup.body.code, 'CBT_ALREADY_SUBMITTED');

    await postWithSession(app, hostB, `/api/v1/cbt/exams/${examId}/close`, {}, adminB, 403);
    const schoolB = await agent()
      .get('/api/v1/cbt/exams')
      .set('Host', hostB)
      .set('Cookie', adminB.cookies)
      .expect(200);
    assert.equal((schoolB.body.exams as Array<{ id: string }>).some((e) => e.id === examId), false);
  },
);
