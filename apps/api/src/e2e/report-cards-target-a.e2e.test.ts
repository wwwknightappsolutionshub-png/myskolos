import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createHttpApp } from '../create-app.js';
import { TEST_ORIGIN, loginSession, postUnsafe, postWithSession } from './http-helpers.js';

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
const password = 'Rc-Ta-E2E-99!';
const adminEmail = `admin.rcta.${stamp}@example.test`;
const adminBEmail = `admin.b.rcta.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  process.env.PRIVATE_FILE_ROOT =
    process.env.PRIVATE_FILE_ROOT ?? `${process.cwd()}/.data/private-files-rcta-e2e`;
  process.env.FILE_SCANNER = process.env.FILE_SCANNER ?? 'test_fixture';
  delete process.env.GRADEBOOK_AI_ENABLED;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'RC Target A E2E A',
    slug: `rcta-a-${stamp}`,
    primaryHost: `rcta-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'RC Target A E2E B',
    slug: `rcta-b-${stamp}`,
    primaryHost: `rcta-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'RCTA Admin A' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'RCTA Admin B' },
    201,
  );
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('Target A: issue card, school PIN, PDF, form-review/reopen, local draft comments', {
  timeout: 180000,
}, async () => {
  const admin = await loginSession(app, hostA, { email: adminEmail, password });
  const adminB = await loginSession(app, hostB, { email: adminBEmail, password });

  const year = await postWithSession(
    app,
    hostA,
    '/api/v1/school/academic-years',
    { name: `RCTA ${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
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
  const grade = await postWithSession(
    app,
    hostA,
    '/api/v1/school/grade-levels',
    {
      code: `RT${String(stamp).slice(-4)}`,
      displayName: 'JSS 1',
      educationStage: 'JSS',
      sequenceNo: (stamp % 800) + 4,
    },
    admin,
    201,
  );
  const klass = await postWithSession(
    app,
    hostA,
    '/api/v1/school/classes',
    { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'JSS 1A' },
    admin,
    201,
  );
  const classId = klass.body.class.id as string;
  const subject = await postWithSession(
    app,
    hostA,
    '/api/v1/school/subjects',
    { code: `ENG${String(stamp).slice(-3)}`, name: 'English Language' },
    admin,
    201,
  );
  await postWithSession(
    app,
    hostA,
    '/api/v1/school/class-subject-offerings',
    { classGroupId: classId, subjectId: subject.body.subject.id },
    admin,
    201,
  );
  const pupil = await postWithSession(
    app,
    hostA,
    '/api/v1/students',
    {
      givenName: 'Tolu',
      familyName: 'Adeyemi',
      dateOfBirth: '2013-05-05',
      gender: 'female',
      academicYearId: yearId,
      classGroupId: classId,
      guardian: {
        givenName: 'Bisi',
        familyName: 'Adeyemi',
        relationship: 'mother',
        email: `g.rcta.${stamp}@example.test`,
      },
    },
    admin,
    201,
  );
  const studentId = pupil.body.student.id as string;
  const admission = pupil.body.student.admissionNumber as string;
  assert.ok(admission);

  await request(app.getHttpServer())
    .get('/api/v1/result-pins')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(404);

  const issued = await postWithSession(
    app,
    hostA,
    '/api/v1/report-cards/issue',
    { classGroupId: classId, academicTermId: termId },
    admin,
    200,
  );
  assert.equal(issued.body.issuedCount, 1);

  const pins = await postWithSession(
    app,
    hostA,
    '/api/v1/result-pins/batches',
    { academicTermId: termId, quantity: 2, usesPerPin: 2 },
    admin,
    201,
  );
  const pinCode = pins.body.pins[0].pinCode as string;
  const serial = pins.body.pins[0].serial as string;
  assert.match(pinCode, /^[A-Z2-9]{8}$/);

  const checked = await postWithSession(
    app,
    hostA,
    '/api/v1/result-checker/check',
    { pinCode, admissionNumber: admission },
    admin,
    200,
  );
  assert.equal(checked.body.student.admissionNumber, admission);
  assert.equal(checked.body.usesRemaining, 1);

  const wrongHost = await request(app.getHttpServer())
    .post('/api/v1/result-checker/check')
    .set('Host', hostB)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', adminB.cookies)
    .set('x-csrf-token', adminB.csrfToken)
    .send({ pinCode, admissionNumber: admission });
  assert.ok(wrongHost.status === 403 || wrongHost.status === 404);

  await postWithSession(app, hostA, '/api/v1/result-pins/void', { serial }, admin, 200);
  const voidedCheck = await request(app.getHttpServer())
    .post('/api/v1/result-checker/check')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', admin.cookies)
    .set('x-csrf-token', admin.csrfToken)
    .send({ pinCode, admissionNumber: admission });
  assert.equal(voidedCheck.status, 403);
  assert.equal(voidedCheck.body.code, 'PIN_CHECK_FAILED');

  const pdfGen = await postWithSession(
    app,
    hostA,
    `/api/v1/report-cards/${studentId}/pdf`,
    { academicTermId: termId },
    admin,
    200,
  );
  assert.equal(pdfGen.body.pdfGenerated, true);

  const pdf = await request(app.getHttpServer())
    .get(`/api/v1/report-cards/${studentId}/pdf`)
    .query({ academicTermId: termId })
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .buffer(true)
    .parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    })
    .expect(200);
  assert.ok(String(pdf.headers['content-type'] ?? '').includes('application/pdf'));
  const pdfBytes = Buffer.isBuffer(pdf.body) ? pdf.body : Buffer.from(pdf.body);
  assert.equal(pdfBytes.subarray(0, 4).toString(), '%PDF');

  const board = await postWithSession(
    app,
    hostA,
    '/api/v1/report-cards/board/form-review',
    { classGroupId: classId, academicTermId: termId },
    admin,
    200,
  );
  assert.ok(board.body.review.formConfirmedAt || board.body.review.locked);

  const reopened = await postWithSession(
    app,
    hostA,
    '/api/v1/report-cards/board/reopen',
    { classGroupId: classId, academicTermId: termId },
    admin,
    200,
  );
  assert.equal(reopened.body.review.locked, false);

  const drafted = await postWithSession(
    app,
    hostA,
    '/api/v1/report-cards/board/draft-comments',
    { classGroupId: classId, academicTermId: termId },
    admin,
    200,
  );
  assert.ok(drafted.body.draftedCount >= 1);
  assert.ok(String(drafted.body.cards[0].formTeacherComment).length > 8);

  await request(app.getHttpServer())
    .get(`/api/v1/report-cards/${studentId}/pdf`)
    .query({ academicTermId: termId })
    .set('Host', hostB)
    .set('Cookie', adminB.cookies)
    .expect((res) => {
      assert.ok(res.status === 403 || res.status === 404);
    });
});
