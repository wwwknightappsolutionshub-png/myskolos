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
let outboxRoot: string;
const stamp = Date.now();
const password = 'Wave6-E2E-99!';
const adminEmail = `admin.w6.${stamp}@example.test`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  outboxRoot = mkdtempSync(join(tmpdir(), 'ms-w6-outbox-'));
  process.env.PRIVATE_FILE_ROOT = outboxRoot;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'Wave6 E2E A',
    slug: `w6-a-${stamp}`,
    primaryHost: `w6-a-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'Wave6 Admin' },
    201,
  );
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
  if (outboxRoot) rmSync(outboxRoot, { recursive: true, force: true });
});

test('Wave 6: outbox reset delivery, viewer, SMTP fail-closed (no named ESP)', { timeout: 180000 }, async () => {
  const creds = await seedPlatformAdminWithMfa(app, hostA, `plat.w6.${stamp}@platform.test`);
  const platform = await platformLoginSession(app, hostA, creds);
  const admin = await loginSession(app, hostA, { email: adminEmail, password });

  const smtpIncomplete = await postWithSession(
    app,
    hostA,
    '/api/v1/platform/email-settings',
    { mode: 'smtp', fromAddress: 'helpline@myskolos.com' },
    platform,
    400,
  );
  assert.equal(smtpIncomplete.body.code, 'EMAIL_SMTP_INCOMPLETE');

  const saved = await postWithSession(
    app,
    hostA,
    '/api/v1/platform/email-settings',
    { mode: 'outbox', fromAddress: 'helpline@myskolos.com' },
    platform,
    200,
  );
  assert.equal(saved.body.mode, 'outbox');

  const testDelivery = await postWithSession(
    app,
    hostA,
    '/api/v1/platform/email-settings/test-delivery',
    {},
    platform,
    200,
  );
  assert.equal(testDelivery.body.delivered, true);
  assert.equal(testDelivery.body.channel, 'outbox');
  assert.ok(testDelivery.body.to);

  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/password-reset/request',
    { email: adminEmail },
    204,
  );

  const listed = await request(app.getHttpServer())
    .get('/api/v1/platform/email-outbox')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', platform.cookies)
    .expect(200);
  const resetRow = (listed.body.items as Array<{ id: string; to: string; purpose: string; subject: string }>).find(
    (row) => row.purpose === 'password_reset' && row.to === adminEmail,
  );
  assert.ok(resetRow, 'expected password_reset outbox row');
  assert.match(resetRow.subject, /password reset/i);
  assert.ok(!JSON.stringify(listed.body.items).includes('/welcome/reset?token='));

  const opened = await request(app.getHttpServer())
    .get(`/api/v1/platform/email-outbox/message?id=${encodeURIComponent(resetRow.id)}`)
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', platform.cookies)
    .expect(200);
  assert.match(String(opened.body.text), /\/welcome\/reset\?token=/);
  assert.ok(!String(opened.body.id ?? '').includes(outboxRoot));

  await request(app.getHttpServer())
    .get('/api/v1/platform/email-outbox/message?id=../secrets.json')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', platform.cookies)
    .expect(400);

  const schoolDenied = await request(app.getHttpServer())
    .get('/api/v1/platform/email-outbox')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', admin.cookies);
  assert.ok(schoolDenied.status === 401 || schoolDenied.status === 403);
});
