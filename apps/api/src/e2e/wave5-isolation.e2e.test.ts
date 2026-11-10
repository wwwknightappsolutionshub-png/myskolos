import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createHttpApp } from '../create-app.js';
import { TEST_ORIGIN, loginSession, postUnsafe } from './http-helpers.js';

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
const password = 'Wave5-E2E-99!';
const adminEmail = `admin.w5.${stamp}@example.test`;
const adminBEmail = `admin.w5b.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'Wave5 E2E A',
    slug: `w5h-a-${stamp}`,
    primaryHost: `w5h-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'Wave5 E2E B',
    slug: `w5h-b-${stamp}`,
    primaryHost: `w5h-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'Wave5 Admin' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'Wave5 Admin B' },
    201,
  );
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('Wave 5: host/cookie isolation negatives on money routes', { timeout: 120000 }, async () => {
  const admin = await loginSession(app, hostA, { email: adminEmail, password });
  const adminB = await loginSession(app, hostB, { email: adminBEmail, password });
  const agent = () => request(app.getHttpServer());

  const stolen = await agent()
    .get('/api/v1/result-pin-sales')
    .set('Host', hostB)
    .set('Cookie', admin.cookies);
  assert.ok(
    stolen.status === 401 || stolen.status === 403,
    `cross-host cookie should deny, got ${stolen.status}`,
  );

  const spoof = await agent()
    .get('/api/v1/payroll/runs')
    .set('Host', hostA)
    .set('x-forwarded-host', hostB)
    .set('Cookie', admin.cookies)
    .expect((res) => {
      assert.ok(res.status === 200 || res.status === 403);
      if (res.status === 200) {
        assert.equal(res.body.tenantId, admin.body.tenantId);
      }
    });
  void spoof;

  const bSales = await agent()
    .get('/api/v1/result-pin-sales')
    .set('Host', hostB)
    .set('Cookie', adminB.cookies)
    .expect(200);
  assert.equal((bSales.body.sales as unknown[]).length, 0);

  const aOnBReceipt = await agent()
    .get('/api/v1/payments/00000000-0000-4000-8000-000000000001/receipt.pdf')
    .set('Host', hostA)
    .set('Cookie', adminB.cookies);
  assert.ok(
    aOnBReceipt.status === 401 || aOnBReceipt.status === 403,
    `foreign session on receipt should deny, got ${aOnBReceipt.status}`,
  );
});
