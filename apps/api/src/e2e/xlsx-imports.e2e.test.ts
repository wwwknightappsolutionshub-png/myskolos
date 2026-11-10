import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { buildXlsxBuffer, createSchoolAccount } from '@myskolos/db';
import { createHttpApp } from '../create-app.js';
import {
  TEST_ORIGIN,
  loginSession,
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

let app: INestApplication;
let env: TestEnv;
let hostA: string;
let hostB: string;
const stamp = Date.now();
const password = 'L11-Xlsx-E2E-99!';
const adminEmail = `admin.l11.${stamp}@example.test`;
const adminBEmail = `admin.l11b.${stamp}@example.test`;
const teacherEmail = `teach.l11.${stamp}@example.test`;
const yearName = `Xlsx Year ${stamp}`;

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
    displayName: 'L11 Xlsx A',
    slug: `l11-a-${stamp}`,
    primaryHost: `l11-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'L11 Xlsx B',
    slug: `l11-b-${stamp}`,
    primaryHost: `l11-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'L11 Admin' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'L11 Admin B' },
    201,
  );
  const tenantA = await env.registry.getById(a.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    await createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'Xlsx Teacher',
      roleId: 'teacher',
    });
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test(
  'L11 XLSX imports: preview, commit, CSV preserved, isolation',
  { timeout: 180000 },
  async () => {
    const admin = await loginSession(app, hostA, { email: adminEmail, password });
    const adminB = await loginSession(app, hostB, { email: adminBEmail, password });
    const teacher = await loginSession(app, hostA, { email: teacherEmail, password });
    const agent = () => request(app.getHttpServer());

    const year = await postWithSession(
      app,
      hostA,
      '/api/v1/school/academic-years',
      { name: yearName, startsOn: '2026-09-01', endsOn: '2027-07-31' },
      admin,
      201,
    );
    const grade = await postWithSession(
      app,
      hostA,
      '/api/v1/school/grade-levels',
      {
        code: `XG${String(stamp).slice(-4)}`,
        displayName: 'Xlsx Grade',
        educationStage: 'PRIMARY',
        sequenceNo: Number(String(stamp).slice(-3)) || 1,
      },
      admin,
      201,
    );
    await postWithSession(
      app,
      hostA,
      '/api/v1/school/classes',
      {
        academicYearId: year.body.academicYear.id,
        gradeLevelId: grade.body.gradeLevel.id,
        name: 'Xlsx 1A',
      },
      admin,
      201,
    );

    const xlsx = await buildXlsxBuffer(
      [
        'given_name',
        'family_name',
        'date_of_birth',
        'academic_year_name',
        'class_name',
        'guardian_given_name',
        'guardian_family_name',
        'guardian_relationship',
        'guardian_phone',
      ],
      [
        ['Ada', 'Okeke', '2014-03-03', yearName, 'Xlsx 1A', 'Ngozi', 'Okeke', 'mother', '08030000000'],
        ['Bad', 'Row', 'not-a-date', yearName, 'Xlsx 1A', 'Ngozi', 'Okeke', 'mother', '08030000000'],
      ],
    );

    await agent()
      .post('/api/v1/imports')
      .set('Host', hostA)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', teacher.cookies)
      .set('x-csrf-token', teacher.csrfToken)
      .field('entityType', 'students')
      .attach('file', xlsx, {
        filename: 'students.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      .expect(403);

    const xls = await agent()
      .post('/api/v1/imports')
      .set('Host', hostA)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrfToken)
      .field('entityType', 'students')
      .attach('file', Buffer.from('PK\x03\x04'), {
        filename: 'students.xls',
        contentType: 'application/vnd.ms-excel',
      })
      .expect(403);
    assert.equal(xls.body.code, 'IMPORT_XLSX_DEFERRED');

    const corrupt = await agent()
      .post('/api/v1/imports')
      .set('Host', hostA)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrfToken)
      .field('entityType', 'students')
      .attach('file', Buffer.from('PK\x03\x04not-xlsx'), {
        filename: 'broken.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      .expect(403);
    assert.equal(corrupt.body.code, 'IMPORT_WORKBOOK_INVALID');

    const uploaded = await agent()
      .post('/api/v1/imports')
      .set('Host', hostA)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrfToken)
      .field('entityType', 'students')
      .attach('file', xlsx, {
        filename: 'students.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      .expect(201);
    assert.equal(uploaded.body.job.validCount, 1);
    assert.equal(uploaded.body.job.invalidCount, 1);
    assert.equal(uploaded.body.job.canCommit, true);
    const jobId = uploaded.body.job.id as string;
    const phoneRow = (uploaded.body.rows as Array<{ previewGivenName?: string; errorCode?: string | null }>).find(
      (r) => r.previewGivenName === 'Ada',
    );
    assert.ok(phoneRow);

    await agent()
      .get(`/api/v1/imports/${jobId}`)
      .set('Host', hostB)
      .set('Cookie', adminB.cookies)
      .expect(403);

    const committed = await postWithSession(
      app,
      hostA,
      `/api/v1/imports/${jobId}/commit`,
      { idempotencyKey: `l11-${jobId}` },
      admin,
      200,
    );
    assert.equal(committed.body.job.status, 'committed');
    assert.equal(committed.body.job.createdCount, 1);

    const again = await postWithSession(
      app,
      hostA,
      `/api/v1/imports/${jobId}/commit`,
      { idempotencyKey: `l11-${jobId}-repeat` },
      admin,
      200,
    );
    assert.equal(again.body.job.createdCount, 1);

    await postWithSession(
      app,
      hostB,
      `/api/v1/imports/${jobId}/commit`,
      { idempotencyKey: `l11-b-${jobId}` },
      admin,
      401,
    );

    const csv = Buffer.from(
      [
        'given_name,family_name,date_of_birth,academic_year_name,class_name,guardian_given_name,guardian_family_name,guardian_relationship',
        `Chidi,Eze,2014-05-01,${yearName},Xlsx 1A,Uche,Eze,father`,
      ].join('\n'),
    );
    const csvUpload = await agent()
      .post('/api/v1/imports')
      .set('Host', hostA)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrfToken)
      .field('entityType', 'students')
      .attach('file', csv, { filename: 'students.csv', contentType: 'text/csv' })
      .expect(201);
    assert.equal(csvUpload.body.job.validCount, 1);

    const teacherXlsx = await buildXlsxBuffer(
      ['given_name', 'family_name', 'job_title'],
      [['Kemi', 'Workbook', 'Mathematics']],
    );
    const teacherJob = await agent()
      .post('/api/v1/imports')
      .set('Host', hostA)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', admin.cookies)
      .set('x-csrf-token', admin.csrfToken)
      .field('entityType', 'teachers')
      .attach('file', teacherXlsx, {
        filename: 'teachers.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      .expect(201);
    assert.equal(teacherJob.body.job.canCommit, true);
    const teacherCommit = await postWithSession(
      app,
      hostA,
      `/api/v1/imports/${teacherJob.body.job.id}/commit`,
      { idempotencyKey: `l11-teach-${teacherJob.body.job.id}` },
      admin,
      200,
    );
    assert.equal(teacherCommit.body.job.createdCount, 1);

    await agent()
      .get('/api/v1/imports')
      .set('Host', 'no-such-l11.test.localhost')
      .expect(401);
    await agent().get('/api/v1/hr/admin').set('Host', hostA).set('Cookie', admin.cookies).expect(404);
  },
);
