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
const stamp = Date.now();
const password = 'Wave8-E2E-99!';
const adminEmail = `admin.w8.${stamp}@example.test`;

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
    displayName: 'Wave8 E2E A',
    slug: `w8-a-${stamp}`,
    primaryHost: `w8-a-${stamp}.test.localhost`,
  });
  hostA = a.primaryHost;
  app = await createHttpApp();
  await postUnsafe(
    app,
    hostA,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: adminEmail, password, displayName: 'Wave8 Admin' },
    201,
  );
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('Wave 8: hosting snapshot, health honesty, restore restricted (no Contabo claim)', { timeout: 180000 }, async () => {
  const creds = await seedPlatformAdminWithMfa(app, hostA, `plat.w8.${stamp}@platform.test`);
  const platform = await platformLoginSession(app, hostA, creds);
  const admin = await loginSession(app, hostA, { email: adminEmail, password });

  const health = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(200);
  assert.equal(health.body.scope, 'local_dependency_probes');
  assert.equal(health.body.liveness, 'separate');
  assert.equal(health.body.checks.controlDatabase.state, 'ok');
  assert.equal(health.body.checks.worker.state, 'unavailable');
  assert.match(String(health.body.residualRisk), /Contabo/i);
  assert.equal(JSON.stringify(health.body).includes('postgres://'), false);

  const snap = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/hosting-readiness')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', platform.cookies)
    .expect(200);
  assert.equal(snap.body.target, 'A');
  assert.equal(snap.body.wave, 8);
  assert.equal(snap.body.productionReady, false);
  assert.equal(snap.body.commerciallyDeployable, false);
  assert.equal(snap.body.classA.tlsExternal, 'NOT_VERIFIED');
  assert.equal(snap.body.classA.stagingHosts, 'OWNER_DECISION_REQUIRED');
  assert.equal(snap.body.classD.contaboStorageSku, 'DEFERRED');
  assert.equal(snap.body.classD.offHostRestoreDrill, 'DEFERRED');
  assert.ok(!JSON.stringify(snap.body).toLowerCase().includes('sku-'));

  await postWithSession(app, hostA, '/api/v1/platform/cc/restore/execute', {}, platform, 403);

  const schoolDenied = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/hosting-readiness')
    .set('Host', hostA)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', admin.cookies);
  assert.ok(schoolDenied.status === 401 || schoolDenied.status === 403);
});
