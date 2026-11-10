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
  postWithSession,
  seedPlatformAdminWithMfa,
  platformLoginSession,
  issueCsrf,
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
let host: string;
let seededTenantId: string;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'CC E2E School',
    slug: `cc-e2e-${Date.now()}`,
    primaryHost: `cc-e2e-${Date.now()}.test.localhost`,
  });
  host = a.primaryHost;
  seededTenantId = a.id;
  app = await createHttpApp();
});

after(async () => {
  await app?.close();
  if (env) await destroyTestEnv(env);
});

test('platform owner provisions a new school via POST /platform/tenants', async () => {
  const stamp = Date.now();
  const creds = await seedPlatformAdminWithMfa(app, host, `cc.prov.${stamp}@platform.test`);
  const session = await platformLoginSession(app, host, creds);

  const slug = `cc-new-${stamp}`;
  const primaryHost = `${slug}.test.localhost`;
  const ownerEmail = `owner.${stamp}@school.test`;
  const created = await postWithSession(
    app,
    host,
    '/api/v1/platform/tenants',
    {
      displayName: `CC New School ${stamp}`,
      slug,
      primaryHost,
      ownerName: 'Owner Ada',
      ownerEmail,
      ownerPhone: '+2348012345678',
    },
    session,
    201,
  );
  assert.equal(created.body.tenant?.slug, slug);
  assert.equal(created.body.tenant?.primary_host, primaryHost);
  assert.equal(created.body.tenant?.lifecycle_state, 'ACTIVE');
  assert.ok(created.body.tenant?.id);
  assert.ok(created.body.owner?.accountId);
  assert.equal(created.body.owner?.email, ownerEmail);
  const inviteToken = created.headers['x-test-owner-invite-token'];
  assert.ok(inviteToken, 'lab invite token header required for e2e');

  const listed = await request(app.getHttpServer())
    .get('/api/v1/platform/tenants')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.ok(
    (listed.body.tenants as Array<{ slug: string }>).some((t) => t.slug === slug),
    'provisioned school appears in registry',
  );

  const csrf = await issueCsrf(app, primaryHost);
  const activated = await request(app.getHttpServer())
    .post('/api/v1/auth/owner-invite/consume')
    .set('Host', primaryHost)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', csrf.cookie)
    .set('x-csrf-token', csrf.token)
    .send({ token: String(inviteToken), newPassword: 'Owner-Activate-Pass-99!' })
    .expect(200);
  assert.equal(activated.body.next, '/app/setup');
  assert.ok(activated.body.accountId);
  assert.match(String(activated.headers['set-cookie'] ?? ''), /myskolos|session/i);

  await postWithSession(
    app,
    host,
    '/api/v1/platform/tenants',
    {
      displayName: 'Bad host school',
      slug: `cc-bad-${stamp}`,
      primaryHost: 'evil.example.com',
      ownerName: 'X',
      ownerEmail: `bad.${stamp}@x.test`,
      ownerPhone: '+2348000000000',
    },
    session,
    400,
  );

  const unauth = await request(app.getHttpServer())
    .post('/api/v1/platform/tenants')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .send({
      displayName: 'No auth',
      slug: `cc-unauth-${stamp}`,
      primaryHost: `cc-unauth-${stamp}.test.localhost`,
      ownerName: 'X',
      ownerEmail: `u.${stamp}@x.test`,
      ownerPhone: '+2348000000001',
    });
  assert.ok(
    unauth.status === 401 || unauth.status === 403,
    `unauthenticated provision must fail closed, got ${unauth.status}`,
  );
});

test('platform CC: accounts, secret config denied, backup create, restore restricted', async () => {
  const stamp = Date.now();
  const creds = await seedPlatformAdminWithMfa(app, host, `cc.e2e.${stamp}@platform.test`);
  const session = await platformLoginSession(app, host, creds);

  const accounts = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/accounts')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.ok(Array.isArray(accounts.body.accounts));
  assert.ok(accounts.body.accounts.length >= 1);

  await postWithSession(
    app,
    host,
    '/api/v1/platform/cc/config',
    { key: 'smtp.password', valuePublic: 'secret' },
    session,
    400,
  );

  const backup = await postWithSession(
    app,
    host,
    '/api/v1/platform/cc/backups',
    { scope: 'control_plane', label: `e2e-backup-${stamp}`, notes: 'e2e' },
    session,
    201,
  );
  assert.ok(backup.body.backup?.id);
  assert.equal(backup.body.backup?.artifactStatus, 'metadata_only');
  assert.equal(backup.body.backup?.verified, false);
  assert.equal(backup.body.backup?.recoverable, false);
  await postWithSession(
    app,
    host,
    '/api/v1/platform/cc/backups',
    { scope: 'control_plane', label: `e2e-backup-forged-${stamp}`, verified: true },
    session,
    400,
  );

  const infra = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/infrastructure')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.equal(infra.body.settings.length, 6);
  const savedHosting = await postWithSession(
    app,
    host,
    '/api/v1/platform/cc/infrastructure/hosting',
    { publicConfig: { provider: 'Contabo', region: 'UK' } },
    session,
    200,
  );
  assert.equal(savedHosting.body.setting.status, 'saved');
  assert.equal(savedHosting.body.setting.offHostRecoveryVerified, false);
  const checkedHosting = await postWithSession(
    app,
    host,
    '/api/v1/platform/cc/infrastructure/hosting/verify',
    {},
    session,
    200,
  );
  assert.equal(checkedHosting.body.setting.status, 'awaiting_external');
  const unauthInfra = await request(app.getHttpServer()).get('/api/v1/platform/cc/infrastructure');
  assert.ok(unauthInfra.status === 401 || unauthInfra.status === 403);
  const alertTest = await postWithSession(
    app,
    host,
    '/api/v1/platform/cc/infrastructure/monitoring/test-delivery',
    {},
    session,
    200,
  );
  assert.equal(alertTest.body.delivered, false);

  await postWithSession(app, host, '/api/v1/platform/cc/restore/execute', {}, session, 403);

  const analytics = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/analytics/summary')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.ok(analytics.body.summary?.tenants);
  assert.ok(Array.isArray(analytics.body.summary?.loginTrends7d));
  assert.ok(typeof analytics.body.summary?.platformAccounts?.mfaEnabled === 'number');

  const searched = await request(app.getHttpServer())
    .get(`/api/v1/platform/tenants?q=${encodeURIComponent('cc-e2e')}`)
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.ok(Array.isArray(searched.body.tenants));

  const ping = await request(app.getHttpServer())
    .get(`/api/v1/platform/cc/tenants/${seededTenantId}/db-health`)
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies);
  assert.ok(ping.status === 200 || ping.status === 403);
  if (ping.status === 200) assert.equal(ping.body.reachable, true);
});
