import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createHttpApp } from '../create-app.js';
import {
  TEST_ORIGIN,
  loginSession,
  postUnsafe,
  postWithSession,
  seedPlatformAdminWithMfa,
  platformLoginSession,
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
let tenantId: string;
let outboxRoot: string;
const stamp = Date.now();
const password = 'Wave7-E2E-99!';
const adminEmail = `admin.w7.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  outboxRoot = mkdtempSync(join(tmpdir(), 'ms-w7-sms-'));
  process.env.PRIVATE_FILE_ROOT = outboxRoot;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'Wave7 E2E A',
    slug: `w7-a-${stamp}`,
    primaryHost: `w7-a-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  tenantId = a.id;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'Wave7 Admin' },
    201,
  );
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
  if (outboxRoot) rmSync(outboxRoot, { recursive: true, force: true });
});

test('Wave 7: lab SMS outbox, viewer, custom-HTTP fail-closed (no invented vendor)', { timeout: 180000 }, async () => {
  const creds = await seedPlatformAdminWithMfa(app, hostA, `plat.w7.${stamp}@platform.test`);
  const platform = await platformLoginSession(app, hostA, creds);
  const admin = await loginSession(app, hostA, { email: adminEmail, password });

  const incomplete = await postWithSession(
    app,
    hostA,
    '/api/v1/platform/messaging-settings',
    { smsAdapter: 'custom_http', smsPlatformEnabled: true },
    platform,
    400,
  );
  assert.equal(incomplete.body.code, 'SMS_CUSTOM_INCOMPLETE');

  const saved = await postWithSession(
    app,
    hostA,
    '/api/v1/platform/messaging-settings',
    { smsAdapter: 'outbox', smsPlatformEnabled: true, smsSenderId: 'MYSKOLOS' },
    platform,
    200,
  );
  assert.equal(saved.body.smsAdapter, 'outbox');

  const plan = await postWithSession(
    app,
    hostA,
    '/api/v1/platform/cc/plans',
    {
      code: `w7sms${stamp}`,
      name: 'Wave 7 SMS lab',
      smsEnabled: true,
    },
    platform,
    201,
  );
  const planId = plan.body.plan.id as string;
  await postWithSession(
    app,
    hostA,
    '/api/v1/platform/cc/entitlements',
    { tenantId, planId, notes: 'wave7' },
    platform,
    201,
  );
  await postWithSession(
    app,
    hostA,
    `/api/v1/platform/messaging-tenants/${tenantId}`,
    { smsEnabled: true },
    platform,
    200,
  );

  const sent = await postWithSession(
    app,
    hostA,
    '/api/v1/platform/sms-outbox/test-send',
    { tenantId, to: '+2348011111111', text: 'Wave 7 lab SMS' },
    platform,
    200,
  );
  assert.equal(sent.body.result.status, 'outbox');

  const listed = await request(app.getHttpServer())
    .get('/api/v1/platform/sms-outbox')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', platform.cookies)
    .expect(200);
  const row = (listed.body.items as Array<{ id: string; to: string; purpose: string }>).find(
    (item) => item.purpose === 'platform_sms_test' && item.to === '+2348011111111',
  );
  assert.ok(row, 'expected lab SMS outbox row');
  assert.ok(!JSON.stringify(listed.body.items).includes('Wave 7 lab SMS'));

  const opened = await request(app.getHttpServer())
    .get(`/api/v1/platform/sms-outbox/message?id=${encodeURIComponent(row.id)}`)
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', platform.cookies)
    .expect(200);
  assert.match(String(opened.body.text), /Wave 7 lab SMS/);

  await request(app.getHttpServer())
    .get('/api/v1/platform/sms-outbox/message?id=../secrets.json')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', platform.cookies)
    .expect(400);

  const schoolDenied = await request(app.getHttpServer())
    .get('/api/v1/platform/sms-outbox')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', admin.cookies);
  assert.ok(schoolDenied.status === 401 || schoolDenied.status === 403);
});
