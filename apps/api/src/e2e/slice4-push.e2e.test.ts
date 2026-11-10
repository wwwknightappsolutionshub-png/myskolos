import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createInAppNotification } from '@myskolos/db';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { createHttpApp } from '../create-app.js';
import {
  TEST_ORIGIN,
  disableSchoolQuietHours,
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

const FAKE_SUB = {
  endpoint: 'https://push.example.test/subscription/slice4',
  keys: {
    p256dh: ['TEST', 'P256DH', 'NOT', 'A', 'LIVE', 'KEY'].join('_'),
    auth: ['TEST', 'PUSH', 'AUTH', 'NOT', 'A', 'LIVE', 'KEY'].join('_'),
  },
};

let app: INestApplication;
let env: TestEnv;
let hostA: string;
let hostB: string;
let tenantId: string;
let outboxRoot: string;
const stamp = Date.now();
const password = 'Slice4-E2E-99!';
const adminAEmail = `admin.s4a.${stamp}@example.test`;
const adminBEmail = `admin.s4b.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  outboxRoot = mkdtempSync(join(tmpdir(), 'ms-s4-push-'));
  process.env.PRIVATE_FILE_ROOT = outboxRoot;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'Slice4 E2E A',
    slug: `s4-a-${stamp}`,
    primaryHost: `s4-a-${stamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'Slice4 E2E B',
    slug: `s4-b-${stamp}`,
    primaryHost: `s4-b-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  hostB = b.primaryHost;
  tenantId = a.id;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminAEmail, password, displayName: 'Slice4 Admin A' },
    201,
  );
  await postUnsafe(
    app,
    hostB,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminBEmail, password, displayName: 'Slice4 Admin B' },
    201,
  );
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
  if (outboxRoot) rmSync(outboxRoot, { recursive: true, force: true });
});

test('Slice 4: Web Push lab outbox, isolation, generic payload (no named vendor)', { timeout: 180000 }, async () => {
  const creds = await seedPlatformAdminWithMfa(app, hostA, `plat.s4.${stamp}@platform.test`);
  const platform = await platformLoginSession(app, hostA, creds);
  const adminA = await loginSession(app, hostA, { email: adminAEmail, password });
  const adminB = await loginSession(app, hostB, { email: adminBEmail, password });
  await disableSchoolQuietHours(app, hostA, adminA);

  const incomplete = await postWithSession(
    app,
    hostA,
    '/api/v1/platform/messaging-settings',
    { pushAdapter: 'web_push', pushPlatformEnabled: true },
    platform,
    400,
  );
  assert.equal(incomplete.body.code, 'PUSH_VAPID_INCOMPLETE');

  const saved = await postWithSession(
    app,
    hostA,
    '/api/v1/platform/messaging-settings',
    { pushAdapter: 'outbox', pushPlatformEnabled: true },
    platform,
    200,
  );
  assert.equal(saved.body.pushAdapter, 'outbox');

  const registered = await postWithSession(
    app,
    hostA,
    '/api/v1/push/devices',
    FAKE_SUB,
    adminA,
    201,
  );
  assert.ok(registered.body.device.id);
  assert.equal(registered.body.device.endpointHost, 'push.example.test');

  const cross = await request(app.getHttpServer())
    .post('/api/v1/push/devices')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', adminB.cookies)
    .set('x-csrf-token', adminB.csrfToken)
    .send(FAKE_SUB);
  assert.ok(cross.status === 401 || cross.status === 403);

  const listedBOnA = await request(app.getHttpServer())
    .get('/api/v1/push/devices')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', adminB.cookies);
  assert.ok(listedBOnA.status === 401 || listedBOnA.status === 403);

  const me = await request(app.getHttpServer())
    .get('/api/v1/auth/me')
    .set('Host', hostA)
    .set('Cookie', adminA.cookies)
    .expect(200);
  const accountId = String(me.body.accountId ?? me.body.id ?? me.body.userId ?? '');
  assert.ok(accountId.length > 8);

  const tenantA = await env.registry.getById(tenantId);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, (c) =>
    createInAppNotification(c, {
      accountId,
      kind: 'school_broadcast',
      title: 'Fee for Ada Balogun ₦5000 clinic mark',
      body: 'Ada Balogun owes term fees and has a clinic visit',
      href: '/app/notifications',
    }),
  );

  const schoolOutbox = await request(app.getHttpServer())
    .get('/api/v1/push/outbox')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', adminA.cookies)
    .expect(200);
  const blob = JSON.stringify(schoolOutbox.body);
  assert.equal(blob.includes('Ada'), false);
  assert.equal(blob.includes('5000'), false);
  assert.equal(blob.includes('clinic'), false);
  const generic = (schoolOutbox.body.items as Array<{ title: string }>).find(
    (item) => item.title === 'New school notice',
  );
  assert.ok(generic, 'expected generic lock-screen title');

  const sent = await postWithSession(
    app,
    hostA,
    '/api/v1/platform/push-outbox/test-send',
    { tenantId, accountId },
    platform,
    200,
  );
  assert.equal(sent.body.result.status, 'outbox');

  const listed = await request(app.getHttpServer())
    .get('/api/v1/platform/push-outbox')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', platform.cookies)
    .expect(200);
  const row = (listed.body.items as Array<{ id: string; purpose: string; title: string }>).find(
    (item) => item.purpose === 'platform_push_test',
  );
  assert.ok(row);
  assert.equal(row.title, 'New platform notice');

  await request(app.getHttpServer())
    .get('/api/v1/platform/push-outbox/message?id=../secrets.json')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', platform.cookies)
    .expect(400);

  const schoolDenied = await request(app.getHttpServer())
    .get('/api/v1/platform/push-outbox')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', adminA.cookies);
  assert.ok(schoolDenied.status === 401 || schoolDenied.status === 403);

  await request(app.getHttpServer())
    .post('/api/v1/auth/logout')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', adminA.cookies)
    .set('x-csrf-token', adminA.csrfToken)
    .expect(204);

  const afterLogout = await request(app.getHttpServer())
    .get('/api/v1/push/devices')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', adminA.cookies);
  assert.ok(afterLogout.status === 401 || afterLogout.status === 403);

  const relogin = await loginSession(app, hostA, { email: adminAEmail, password });
  const devicesAfter = await request(app.getHttpServer())
    .get('/api/v1/push/devices')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', relogin.cookies)
    .expect(200);
  assert.equal((devicesAfter.body.devices as unknown[]).length, 0);
});
