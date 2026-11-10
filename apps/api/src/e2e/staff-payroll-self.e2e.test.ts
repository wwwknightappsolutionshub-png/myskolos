import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createSchoolAccount } from '@myskolos/db';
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
const password = 'Staff-Self-E2E-99!';
const adminEmail = `admin.self.${stamp}@example.test`;
const driverEmail = `driver.self.${stamp}@example.test`;
const adminBEmail = `admin.b.self.${stamp}@example.test`;
let driverAccountId = '';

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'Staff Self E2E A',
    slug: `ss-a-${stamp}`,
    primaryHost: `ss-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'Staff Self E2E B',
    slug: `ss-b-${stamp}`,
    primaryHost: `ss-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  app = await createHttpApp();

  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'Staff Self Admin A' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'Staff Self Admin B' },
    201,
  );
  const tenantA = await env.registry.getById(a.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, async (client) => {
    const driver = await createSchoolAccount(client, {
      email: driverEmail,
      password,
      displayName: 'Local Driver',
      roleId: 'driver',
    });
    driverAccountId = driver.id;
  });
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('driver payslip, advance request, self profile; hostel denied; tenant isolation', async () => {
  const admin = await loginSession(app, hostA, { email: adminEmail, password });
  const driver = await loginSession(app, hostA, { email: driverEmail, password });
  const adminB = await loginSession(app, hostB, { email: adminBEmail, password });

  await postWithSession(
    app,
    hostA,
    '/api/v1/staff',
    {
      givenName: 'Local',
      familyName: 'Driver',
      accountId: driverAccountId,
      jobTitle: 'Driver',
    },
    admin,
    201,
  );

  const hostel = await request(app.getHttpServer())
    .get('/api/v1/hostels')
    .set('Host', hostA)
    .set('Cookie', driver.cookies);
  assert.equal(hostel.status, 403);

  const entries = await request(app.getHttpServer())
    .get('/api/v1/payroll/entries')
    .set('Host', hostA)
    .set('Cookie', driver.cookies)
    .expect(200);
  assert.ok(Array.isArray(entries.body.entries));

  const created = await postWithSession(
    app,
    hostA,
    '/api/v1/payroll/advances',
    { amountKobo: 2000000, reason: 'Fuel float for the next school week' },
    driver,
    201,
  );
  assert.match(String(created.body.advance.ticketNumber), /^ADV-/);
  assert.equal(created.body.advance.status, 'open');

  const listed = await request(app.getHttpServer())
    .get('/api/v1/payroll/advances')
    .set('Host', hostA)
    .set('Cookie', driver.cookies)
    .expect(200);
  assert.equal((listed.body.advances as unknown[]).length, 1);

  await request(app.getHttpServer())
    .get('/api/v1/payroll/advances')
    .set('Host', hostB)
    .set('Cookie', adminB.cookies)
    .expect(200)
    .expect((res) => {
      assert.equal((res.body.advances as unknown[]).length, 0);
    });

  const accepted = await patchWithSession(
    app,
    hostA,
    `/api/v1/payroll/advances/${created.body.advance.id}`,
    { status: 'accepted' },
    admin,
    200,
  );
  assert.equal(accepted.body.advance.status, 'accepted');

  await patchWithSession(
    app,
    hostA,
    `/api/v1/payroll/advances/${created.body.advance.id}`,
    { status: 'accepted' },
    driver,
    403,
  );

  const patched = await patchWithSession(
    app,
    hostA,
    '/api/v1/portal/staff',
    {
      givenName: 'Gbade',
      familyName: 'Driver',
      phoneWhatsapp: '08000000001',
      addressLine: 'Park lane depot',
      jobTitle: 'Bus driver',
      department: 'Transport',
      startedOn: '2024-01-15',
    },
    driver,
    200,
  );
  assert.equal(patched.body.staff.givenName, 'Gbade');
  assert.equal(patched.body.staff.phoneWhatsapp, '08000000001');
  assert.equal(patched.body.staff.employmentStatus, 'active');

  await patchWithSession(
    app,
    hostA,
    '/api/v1/portal/staff',
    { employmentStatus: 'inactive' },
    driver,
    403,
  );

  const clock = await postWithSession(
    app,
    hostA,
    '/api/v1/transport/drivers/me/clock',
    { kind: 'clock_in' },
    driver,
    201,
  );
  assert.equal(clock.body.driver.accountId, driverAccountId);
  assert.ok(clock.body.driver.fullName);
});
