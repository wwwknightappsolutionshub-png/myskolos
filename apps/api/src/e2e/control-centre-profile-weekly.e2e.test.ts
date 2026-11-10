import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { previousCalendarWeek } from '@myskolos/db';
import { createHttpApp } from '../create-app.js';
import {
  TEST_ORIGIN,
  loginSession,
  patchWithSession,
  postUnsafe,
  postWithSession,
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

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

let app: INestApplication;
let env: TestEnv;
let hostA: string;
let hostB: string;
let tenantAId: string;
const stamp = Date.now();
const password = 'Ctrl-Weekly-E2E-99!';
const adminEmail = `admin.cw.${stamp}@example.test`;
const adminBEmail = `admin.b.cw.${stamp}@example.test`;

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
    displayName: 'Ctrl Weekly E2E A',
    slug: `cw-a-${stamp}`,
    primaryHost: `cw-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'Ctrl Weekly E2E B',
    slug: `cw-b-${stamp}`,
    primaryHost: `cw-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  tenantAId = a.id;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'Ctrl Weekly Admin' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'Ctrl Weekly Admin B' },
    201,
  );
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('own photo creates a staff profile and weekly notes stay tenant-local', async () => {
  const admin = await loginSession(app, hostA, { email: adminEmail, password });
  const adminB = await loginSession(app, hostB, { email: adminBEmail, password });

  const enroll = await request(app.getHttpServer())
    .post('/api/v1/auth/mfa/enroll/start')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', admin.cookies)
    .set('x-csrf-token', admin.csrfToken)
    .send({})
    .expect(403);
  assert.equal(enroll.body.code, 'MFA_ALREADY_ENABLED');

  const before = await request(app.getHttpServer())
    .get('/api/v1/school/control-centre')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.equal(before.body.me.photoDocumentId, null);

  const photo = await request(app.getHttpServer())
    .post('/api/v1/school/control-centre/photo')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', admin.cookies)
    .set('x-csrf-token', admin.csrfToken)
    .attach('file', PNG_1X1, { filename: 'owner.png', contentType: 'image/png' })
    .expect(200);
  assert.ok(photo.body.photoDocumentId);
  assert.ok(photo.body.staffProfileId);

  const after = await request(app.getHttpServer())
    .get('/api/v1/school/control-centre')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.equal(after.body.me.photoDocumentId, photo.body.photoDocumentId);
  assert.equal(after.body.me.staffProfileId, photo.body.staffProfileId);

  const offRun = await postWithSession(
    app,
    hostA,
    '/api/v1/school/control-centre/weekly-updates/run',
    {},
    admin,
    403,
  );
  assert.equal(offRun.body.code, 'WEEKLY_UPDATES_OFF');

  await patchWithSession(
    app,
    hostA,
    '/api/v1/school/control-centre',
    { weeklyUpdatesEnabled: true },
    admin,
    200,
  );

  const empty = await request(app.getHttpServer())
    .get('/api/v1/school/control-centre/weekly-updates')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.equal(empty.body.enabled, true);
  assert.equal(empty.body.notes.length, 0);

  const quiet = await postWithSession(
    app,
    hostA,
    '/api/v1/school/control-centre/weekly-updates/run',
    {},
    admin,
    200,
  );
  assert.equal(quiet.body.created, 0);

  const year = await postWithSession(
    app,
    hostA,
    '/api/v1/school/academic-years',
    { name: `CW ${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
    admin,
    201,
  );
  const yearId = year.body.academicYear.id as string;
  const grade = await postWithSession(
    app,
    hostA,
    '/api/v1/school/grade-levels',
    {
      code: `CW${String(stamp).slice(-4)}`,
      displayName: 'JSS 1',
      educationStage: 'JSS',
      sequenceNo: (stamp % 800) + 3,
    },
    admin,
    201,
  );
  const klass = await postWithSession(
    app,
    hostA,
    '/api/v1/school/classes',
    { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'JSS 1W' },
    admin,
    201,
  );
  const pupil = await postWithSession(
    app,
    hostA,
    '/api/v1/students',
    {
      givenName: 'Ada',
      familyName: 'Okeke',
      dateOfBirth: '2014-03-03',
      academicYearId: yearId,
      classGroupId: klass.body.class.id,
      guardian: {
        givenName: 'Parent',
        familyName: 'Okeke',
        relationship: 'mother',
        email: `g.cw.${stamp}@example.test`,
      },
    },
    admin,
    201,
  );
  const studentId = pupil.body.student.id as string;
  const { weekStart } = previousCalendarWeek();
  const tenantA = await env.registry.getById(tenantAId);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    const enrolment = await client.query<{ id: string }>(
      `SELECT id FROM student_enrolments WHERE student_id = $1 AND status = 'enrolled'`,
      [studentId],
    );
    assert.ok(enrolment.rows[0]);
    const sessionId = randomUUID();
    const recordId = randomUUID();
    await client.query(
      `INSERT INTO attendance_sessions (id, class_group_id, academic_year_id, session_date)
       VALUES ($1,$2,$3,$4::date)`,
      [sessionId, klass.body.class.id, yearId, weekStart],
    );
    await client.query(
      `INSERT INTO attendance_records (id, session_id, student_id, enrolment_id, status)
       VALUES ($1,$2,$3,$4,'absent')`,
      [recordId, sessionId, studentId, enrolment.rows[0].id],
    );
  });

  const sent = await postWithSession(
    app,
    hostA,
    '/api/v1/school/control-centre/weekly-updates/run',
    {},
    admin,
    200,
  );
  assert.equal(sent.body.created, 1);

  const listed = await request(app.getHttpServer())
    .get('/api/v1/school/control-centre/weekly-updates')
    .set('Host', hostA)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.equal(listed.body.notes.length, 1);
  assert.match(listed.body.notes[0].body, /absence/);
  assert.doesNotMatch(listed.body.notes[0].body, /Ada|Okeke/);

  const other = await request(app.getHttpServer())
    .get('/api/v1/school/control-centre/weekly-updates')
    .set('Host', hostB)
    .set('Cookie', adminB.cookies)
    .expect(200);
  assert.equal(other.body.notes.length, 0);

  const replay = await postWithSession(
    app,
    hostA,
    '/api/v1/school/control-centre/weekly-updates/run',
    {},
    admin,
    200,
  );
  assert.equal(replay.body.created, 0);
  assert.equal(replay.body.skippedDuplicate, 1);
});
