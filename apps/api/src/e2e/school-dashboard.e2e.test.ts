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
const password = 'School-Dash-E2E-99!';
const adminEmail = `admin.dash.${stamp}@example.test`;
const teacherEmail = `teacher.dash.${stamp}@example.test`;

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
    displayName: 'Dash E2E A',
    slug: `dash-e2e-a-${stamp}`,
    primaryHost: `dash-e2e-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'Dash E2E B',
    slug: `dash-e2e-b-${stamp}`,
    primaryHost: `dash-e2e-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  app = await createHttpApp();

  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'Dash Admin A' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: `admin.b.dash.${stamp}@example.test`, password, displayName: 'Dash Admin B' },
    201,
  );
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('school dashboard overview + directories; teacher denied; cross-tenant denied', async () => {
  const sessionA = await loginSession(app, hostA, { email: adminEmail, password });

  const overview = await request(app.getHttpServer())
    .get('/api/v1/school/dashboard/overview')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  assert.equal(overview.body.tenantId != null, true);
  assert.equal(typeof overview.body.overview.studentsTotal, 'number');
  assert.equal(typeof overview.body.overview.invoicesOutstandingKobo, 'number');
  assert.ok(overview.body.overview.schoolAccounts >= 1);
  assert.equal(typeof overview.body.overview.brief.enrolled, 'number');
  assert.equal(Array.isArray(overview.body.overview.brief.attendanceWeeks), true);
  assert.equal(overview.body.overview.brief.attendanceWeeks.length, 8);

  const guardians = await request(app.getHttpServer())
    .get('/api/v1/school/guardians')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  assert.ok(Array.isArray(guardians.body.guardians));

  const accounts = await request(app.getHttpServer())
    .get('/api/v1/school/accounts')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  assert.ok(accounts.body.accounts.some((a: { email: string }) => a.email === adminEmail.toLowerCase()));

  const teacherCtx = await request(app.getHttpServer())
    .get('/api/v1/school/dashboard/teacher')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  assert.ok(Array.isArray(teacherCtx.body.context.formClassAssignments));

  // Cross-tenant: School A session must not read School B overview by Host swap alone.
  await request(app.getHttpServer())
    .get('/api/v1/school/dashboard/overview')
    .set('Host', hostB)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', sessionA.cookies)
    .expect(401);

  // Teacher without school_admin cannot read admin overview / account directory.
  const tenantA = await env.registry.resolveActiveByHost(hostA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    const { createSchoolAccount } = await import('@myskolos/db');
    await createSchoolAccount(client, {
      email: teacherEmail,
      password,
      displayName: 'Dash Teacher',
      roleId: 'teacher',
    });
  });

  const teacherSession = await loginSession(app, hostA, { email: teacherEmail, password });

  await request(app.getHttpServer())
    .get('/api/v1/school/dashboard/overview')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', teacherSession.cookies)
    .expect(403);

  await request(app.getHttpServer())
    .get('/api/v1/school/accounts')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', teacherSession.cookies)
    .expect(403);

  const tCtx = await request(app.getHttpServer())
    .get('/api/v1/school/dashboard/teacher')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', teacherSession.cookies)
    .expect(200);
  assert.equal(tCtx.body.context.teachingAssignmentCount, 0);
  assert.deepEqual(tCtx.body.context.formClassAssignments, []);
});
