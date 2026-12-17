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

test('platform CC: tenant usage aggregates (OD-13 B4)', async () => {
  const stamp = Date.now();
  const creds = await seedPlatformAdminWithMfa(app, host, `cc.usage.${stamp}@platform.test`);
  const session = await platformLoginSession(app, host, creds);

  const refresh = await postWithSession(
    app,
    host,
    `/api/v1/platform/cc/tenants/${seededTenantId}/usage/refresh`,
    {},
    session,
    200,
  );
  assert.equal(refresh.body.status, 'success');

  const one = await request(app.getHttpServer())
    .get(`/api/v1/platform/cc/tenants/${seededTenantId}/usage`)
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.equal(one.body.rollup?.tenantId, seededTenantId);
  assert.equal(one.body.rollup?.lastJobStatus, 'success');
  assert.ok(typeof one.body.rollup?.schoolAccountsActive === 'number');

  const fleet = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/tenants/usage')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.ok(Array.isArray(fleet.body.rollups));
  assert.ok(typeof fleet.body.fleet?.studentsCount === 'number');
  assert.ok(fleet.body.rollups.some((r: { tenantId: string }) => r.tenantId === seededTenantId));

  const unauth = await request(app.getHttpServer()).get('/api/v1/platform/cc/tenants/usage');
  assert.ok(unauth.status === 401 || unauth.status === 403);
});

test('platform CC: MRR dashboard API (SaaS control plane)', async () => {
  const stamp = Date.now();
  const creds = await seedPlatformAdminWithMfa(app, host, `cc.mrr.${stamp}@platform.test`);
  const session = await platformLoginSession(app, host, creds);

  const mrr = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/billing/mrr')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.ok(typeof mrr.body.dashboard?.mrrMinor === 'number');
  assert.ok(Array.isArray(mrr.body.dashboard?.byPlan));
  assert.ok(Array.isArray(mrr.body.dashboard?.trend6m));
  assert.equal(typeof mrr.body.dashboard?.currency, 'string');
});

test('platform CC: feature flags list and evaluate', async () => {
  const stamp = Date.now();
  const creds = await seedPlatformAdminWithMfa(app, host, `cc.flags.${stamp}@platform.test`);
  const session = await platformLoginSession(app, host, creds);

  const listed = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/feature-flags')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.ok(Array.isArray(listed.body.flags));
  assert.ok(listed.body.flags.some((f: { code: string }) => f.code === 'platform_mrr_dashboard'));

  const evalRes = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/feature-flags/platform_mrr_dashboard/evaluate')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.equal(evalRes.body.enabled, true);
});

test('platform CC: usage aggregates report (B4)', async () => {
  const stamp = Date.now();
  const creds = await seedPlatformAdminWithMfa(app, host, `cc.rptusage.${stamp}@platform.test`);
  const session = await platformLoginSession(app, host, creds);

  const report = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/reports/usage')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.ok(report.body.report?.generatedAt);
  assert.ok(typeof report.body.report?.fleet?.studentsCount === 'number');
  assert.ok(Array.isArray(report.body.report?.schools));

  const csv = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/reports/usage.csv')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.match(String(csv.headers['content-type'] ?? ''), /text\/csv/i);
  assert.ok(String(csv.text).includes('slug'));
});

test('platform CC: schools registry with B4 rollups', async () => {
  const stamp = Date.now();
  const creds = await seedPlatformAdminWithMfa(app, host, `cc.reg.${stamp}@platform.test`);
  const session = await platformLoginSession(app, host, creds);

  const registry = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/schools/registry')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.ok(Array.isArray(registry.body.schools));
  assert.ok(typeof registry.body.fleet?.studentsCount === 'number');
  assert.ok(
    registry.body.schools.some((s: { id: string }) => s.id === seededTenantId),
    'seeded school in registry',
  );
  const seeded = registry.body.schools.find((s: { id: string }) => s.id === seededTenantId) as {
    usage?: { lastJobStatus?: string };
  };
  assert.ok(seeded?.usage);
});

test('platform CC: school users fleet (B4)', async () => {
  const stamp = Date.now();
  const creds = await seedPlatformAdminWithMfa(app, host, `cc.fleet.${stamp}@platform.test`);
  const session = await platformLoginSession(app, host, creds);

  const fleet = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/users/fleet')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.ok(Array.isArray(fleet.body.rollups));
  assert.ok(typeof fleet.body.fleet?.schoolAccountsActive === 'number');
  assert.ok(
    fleet.body.rollups.some((r: { tenantId: string }) => r.tenantId === seededTenantId),
    'seeded school present',
  );

  const alias = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/tenants/usage')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.equal(typeof alias.body.fleet?.studentsCount, 'number');

  const unauth = await request(app.getHttpServer()).get('/api/v1/platform/cc/users/fleet');
  assert.ok(unauth.status === 401 || unauth.status === 403);
});

test('platform CC: support help desk tickets kb', async () => {
  const stamp = Date.now();
  const creds = await seedPlatformAdminWithMfa(app, host, `cc.help.${stamp}@platform.test`);
  const session = await platformLoginSession(app, host, creds);

  const created = await postWithSession(
    app,
    host,
    '/api/v1/platform/cc/support/tickets',
    {
      subject: 'Lab ticket',
      body: 'Operator opened ticket for e2e.',
      tenantId: seededTenantId,
    },
    session,
    201,
  );
  assert.ok(created.body.ticket?.ticketRef);
  const ticketId = created.body.ticket.id as string;

  const listed = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/support/tickets')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.ok(
    (listed.body.tickets as Array<{ id: string }>).some((t) => t.id === ticketId),
    'ticket listed',
  );

  await postWithSession(
    app,
    host,
    '/api/v1/platform/cc/support/kb',
    {
      slug: `e2e-kb-${stamp}`,
      title: 'E2E KB',
      body: 'Published for tests.',
      status: 'published',
    },
    session,
    200,
  );

  const kb = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/support/kb')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.ok((kb.body.articles as Array<{ slug: string }>).some((a) => a.slug === `e2e-kb-${stamp}`));

  const unauth = await request(app.getHttpServer()).get('/api/v1/platform/cc/support/tickets');
  assert.ok(unauth.status === 401 || unauth.status === 403);
});

test('platform CC: webhooks registry and test delivery', async () => {
  const stamp = Date.now();
  const creds = await seedPlatformAdminWithMfa(app, host, `cc.hook.${stamp}@platform.test`);
  const session = await platformLoginSession(app, host, creds);

  const http = await import('node:http');
  const server = http.createServer((_req, res) => {
    res.writeHead(204);
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const port = addr.port;
  const targetUrl = `http://127.0.0.1:${port}/hook`;

  try {
    const saved = await postWithSession(
      app,
      host,
      '/api/v1/platform/cc/webhooks/endpoints',
      {
        code: `e2e_hook_${stamp}`,
        label: 'E2E hook',
        targetUrl,
        eventTypes: ['platform.ping'],
        status: 'enabled',
      },
      session,
      200,
    );
    const endpointId = saved.body.endpoint?.id as string;
    assert.ok(endpointId);

    const listed = await request(app.getHttpServer())
      .get('/api/v1/platform/cc/webhooks/endpoints')
      .set('Host', host)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', session.cookies)
      .expect(200);
    assert.ok(
      (listed.body.endpoints as Array<{ id: string }>).some((e) => e.id === endpointId),
      'endpoint listed',
    );

    const testDel = await postWithSession(
      app,
      host,
      `/api/v1/platform/cc/webhooks/endpoints/${endpointId}/test`,
      { eventType: 'platform.ping' },
      session,
      200,
    );
    assert.equal(testDel.body.delivery?.deliveryStatus, 'success');
    assert.equal(testDel.body.delivery?.httpStatus, 204);

    const deliveries = await request(app.getHttpServer())
      .get(`/api/v1/platform/cc/webhooks/deliveries?endpointId=${endpointId}`)
      .set('Host', host)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', session.cookies)
      .expect(200);
    assert.ok((deliveries.body.deliveries as unknown[]).length >= 1);

    const blocked = await postWithSession(
      app,
      host,
      '/api/v1/platform/cc/webhooks/endpoints',
      {
        code: `e2e_bad_${stamp}`,
        label: 'Blocked',
        targetUrl: 'https://example.com/hook',
        eventTypes: ['platform.ping'],
      },
      session,
      403,
    );
    assert.ok(blocked.body?.code === 'WEBHOOK_TARGET_BLOCKED' || blocked.status === 403);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  const unauth = await request(app.getHttpServer()).get('/api/v1/platform/cc/webhooks/endpoints');
  assert.ok(unauth.status === 401 || unauth.status === 403);
});

test('platform CC: import export job monitor', async () => {
  const stamp = Date.now();
  const creds = await seedPlatformAdminWithMfa(app, host, `cc.jobs.${stamp}@platform.test`);
  const session = await platformLoginSession(app, host, creds);

  const monitor = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/jobs/import-export')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.ok(monitor.body.monitor?.generatedAt);
  assert.equal(monitor.body.monitor?.exportJobs?.implemented, false);
  assert.equal(typeof monitor.body.monitor?.fleet?.tenantsScanned, 'number');
  assert.ok(Array.isArray(monitor.body.monitor?.recentImports));

  const scoped = await request(app.getHttpServer())
    .get(`/api/v1/platform/cc/jobs/import-export?tenantId=${seededTenantId}`)
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.ok(
    scoped.body.monitor?.tenantSummaries?.some(
      (t: { tenantId: string }) => t.tenantId === seededTenantId,
    ),
  );

  const unauth = await request(app.getHttpServer()).get('/api/v1/platform/cc/jobs/import-export');
  assert.ok(unauth.status === 401 || unauth.status === 403);
});

test('platform CC: admin audit history', async () => {
  const stamp = Date.now();
  const creds = await seedPlatformAdminWithMfa(app, host, `cc.audit.${stamp}@platform.test`);
  const session = await platformLoginSession(app, host, creds);

  const history = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/audit/history?actionPrefix=platform.&limit=20&offset=0')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.ok(history.body.history?.generatedAt);
  assert.equal(typeof history.body.history?.total, 'number');
  assert.ok(Array.isArray(history.body.history?.events));

  const csv = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/audit/history.csv?actionPrefix=platform.')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.match(String(csv.headers['content-type'] ?? ''), /text\/csv/i);
  assert.ok(String(csv.text).includes('action'));

  const unauth = await request(app.getHttpServer()).get('/api/v1/platform/cc/audit/history');
  assert.ok(unauth.status === 401 || unauth.status === 403);
});

test('platform CC: operations health and maintenance', async () => {
  const stamp = Date.now();
  const creds = await seedPlatformAdminWithMfa(app, host, `cc.ops.${stamp}@platform.test`);
  const session = await platformLoginSession(app, host, creds);

  const health = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/operations/health')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.ok(health.body.health?.generatedAt);
  assert.equal(typeof health.body.health?.databases?.tenantsScanned, 'number');
  assert.ok(
    health.body.health?.databases?.samples?.some(
      (s: { tenantId: string }) => s.tenantId === seededTenantId,
    ),
  );

  const saved = await postWithSession(
    app,
    host,
    '/api/v1/platform/cc/operations/maintenance',
    {
      title: `E2E window ${stamp}`,
      summary: 'Lab',
      status: 'scheduled',
      startsAt: new Date(Date.now() + 3600_000).toISOString(),
      endsAt: new Date(Date.now() + 7200_000).toISOString(),
    },
    session,
    200,
  );
  assert.ok(saved.body.window?.id);

  const listed = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/operations/maintenance')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  const windows = listed.body.windows as Array<{ id: string; title: string }>;
  assert.ok(windows.some((w) => w.title === `E2E window ${stamp}`));

  const unauth = await request(app.getHttpServer()).get('/api/v1/platform/cc/operations/health');
  assert.ok(unauth.status === 401 || unauth.status === 403);
});

test('platform CC: security denials desk', async () => {
  const stamp = Date.now();
  const creds = await seedPlatformAdminWithMfa(app, host, `cc.deny.${stamp}@platform.test`);
  const session = await platformLoginSession(app, host, creds);

  const denials = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/security/denials')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.ok(denials.body.denials?.generatedAt);
  assert.equal(typeof denials.body.denials?.fleet?.failedAttempts24h, 'number');
  assert.ok(Array.isArray(denials.body.denials?.grantEvents));
  assert.ok(Array.isArray(denials.body.denials?.anomalies));

  const unauth = await request(app.getHttpServer()).get('/api/v1/platform/cc/security/denials');
  assert.ok(unauth.status === 401 || unauth.status === 403);
});

test('platform CC: API activity trends', async () => {
  const stamp = Date.now();
  const creds = await seedPlatformAdminWithMfa(app, host, `cc.api.${stamp}@platform.test`);
  const session = await platformLoginSession(app, host, creds);

  const trends = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/analytics/api-activity?days=7')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.equal(trends.body.trends?.days, 7);
  assert.equal(trends.body.trends?.byDay?.length, 7);
  assert.ok(Array.isArray(trends.body.trends?.byAuditPrefix));

  const unauth = await request(app.getHttpServer()).get('/api/v1/platform/cc/analytics/api-activity');
  assert.ok(unauth.status === 401 || unauth.status === 403);
});

test('platform CC: privileged-access review', async () => {
  const stamp = Date.now();
  const creds = await seedPlatformAdminWithMfa(app, host, `cc.priv.${stamp}@platform.test`);
  const session = await platformLoginSession(app, host, creds);

  const review = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/users/privileged-review?limit=20&offset=0')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.ok(review.body.review?.generatedAt);
  assert.equal(typeof review.body.review?.totalEvents, 'number');
  assert.ok(Array.isArray(review.body.review?.events));
  assert.ok(Array.isArray(review.body.review?.sessions));
  assert.ok(
    review.body.review.sessions.some((s: { email: string }) => s.email === creds.email),
    'login session listed',
  );

  const unauth = await request(app.getHttpServer()).get('/api/v1/platform/cc/users/privileged-review');
  assert.ok(unauth.status === 401 || unauth.status === 403);
});

test('platform CC: configuration change history', async () => {
  const stamp = Date.now();
  const creds = await seedPlatformAdminWithMfa(app, host, `cc.cfgh.${stamp}@platform.test`);
  const session = await platformLoginSession(app, host, creds);
  const key = `lab.banner_e2e_${stamp}`;

  await postWithSession(
    app,
    host,
    '/api/v1/platform/cc/config',
    { key, valuePublic: 'alpha', description: 'e2e' },
    session,
    200,
  );
  await postWithSession(
    app,
    host,
    '/api/v1/platform/cc/config',
    { key, valuePublic: 'beta', description: 'e2e' },
    session,
    200,
  );

  const history = await request(app.getHttpServer())
    .get(`/api/v1/platform/cc/config/history?key=${key}`)
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.ok(history.body.history?.generatedAt);
  assert.ok(history.body.history.total >= 2);
  assert.ok(history.body.history.currentEntries.some((e: { key: string }) => e.key === key));
  const latest = history.body.history.events.find(
    (e: { action: string; meta?: { valuePublic?: string } }) => e.action === 'platform.config.upsert',
  );
  assert.equal(latest?.meta?.valuePublic, 'beta');

  const csv = await request(app.getHttpServer())
    .get(`/api/v1/platform/cc/config/history.csv?key=${key}`)
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.match(String(csv.headers['content-type'] ?? ''), /text\/csv/i);
  assert.ok(String(csv.text).includes(key));

  const unauth = await request(app.getHttpServer()).get('/api/v1/platform/cc/config/history');
  assert.ok(unauth.status === 401 || unauth.status === 403);
});

test('platform CC: lifecycle export and security trends', async () => {
  const stamp = Date.now();
  const creds = await seedPlatformAdminWithMfa(app, host, `cc.rptlife.${stamp}@platform.test`);
  const session = await platformLoginSession(app, host, creds);

  const life = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/reports/lifecycle')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.ok(life.body.report?.generatedAt);
  assert.ok(Array.isArray(life.body.report?.byState));
  assert.ok(Array.isArray(life.body.report?.schools));
  const sample = life.body.report.schools[0];
  if (sample) {
    assert.equal(sample.dbName, undefined);
    assert.equal(sample.secretRef, undefined);
  }

  const lifeCsv = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/reports/lifecycle.csv')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.match(String(lifeCsv.headers['content-type'] ?? ''), /text\/csv/i);
  assert.ok(String(lifeCsv.text).includes('lifecycle_state'));
  assert.ok(!String(lifeCsv.text).includes('secret_ref'));
  assert.ok(!String(lifeCsv.text).includes('db_name'));

  const trends = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/reports/security-trends?days=7')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.equal(trends.body.trends?.days, 7);
  assert.equal(trends.body.trends?.byDay?.length, 7);
  assert.ok(typeof trends.body.trends?.totals?.failedAuthAttempts === 'number');

  const trendCsv = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/reports/security-trends.csv?days=7')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.match(String(trendCsv.headers['content-type'] ?? ''), /text\/csv/i);
  assert.ok(String(trendCsv.text).includes('failed_auth_attempts'));

  const unauth = await request(app.getHttpServer()).get('/api/v1/platform/cc/reports/lifecycle');
  assert.ok(unauth.status === 401 || unauth.status === 403);
});

test('platform CC: unified action queue', async () => {
  const stamp = Date.now();
  const creds = await seedPlatformAdminWithMfa(app, host, `cc.queue.${stamp}@platform.test`);
  const session = await platformLoginSession(app, host, creds);
  const title = `Queue e2e ${stamp}`;

  await postWithSession(
    app,
    host,
    '/api/v1/platform/cc/incidents',
    { title, severity: 'high', summary: 'synthetic', ownerLabel: 'Ops desk' },
    session,
    201,
  );

  const queue = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/overview/action-queue?limit=100')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.ok(queue.body.queue?.generatedAt);
  assert.ok(queue.body.queue.items.some((i: { title: string; kind: string }) => i.title === title && i.kind === 'incident'));
  assert.equal(typeof queue.body.queue.counts?.incident, 'number');

  const csv = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/overview/action-queue.csv')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.match(String(csv.headers['content-type'] ?? ''), /text\/csv/i);
  assert.ok(String(csv.text).includes(title));

  const unauth = await request(app.getHttpServer()).get('/api/v1/platform/cc/overview/action-queue');
  assert.ok(unauth.status === 401 || unauth.status === 403);
});

test('platform CC: DPA follow-up tracker', async () => {
  const stamp = Date.now();
  const creds = await seedPlatformAdminWithMfa(app, host, `cc.dpa.${stamp}@platform.test`);
  const session = await platformLoginSession(app, host, creds);

  const listed = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/privacy/dpa')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.equal(listed.body.tracker?.artefact?.legalClaim, 'not_claimed');
  assert.equal(listed.body.tracker?.artefact?.artefactStatus, 'owner_draft_recorded');
  assert.ok(
    listed.body.tracker.schools.some((s: { tenantId: string }) => s.tenantId === seededTenantId),
  );

  const rejected = await postWithSession(
    app,
    host,
    '/api/v1/platform/cc/privacy/dpa',
    { tenantId: seededTenantId, followUp: 'accepted', note: 'no' },
    session,
    400,
  );
  assert.equal(rejected.body.code, 'DPA_FOLLOW_UP_INVALID');

  await postWithSession(
    app,
    host,
    '/api/v1/platform/cc/privacy/dpa',
    { tenantId: seededTenantId, followUp: 'copy_sent', note: 'file copy only' },
    session,
    200,
  );

  const again = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/privacy/dpa')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  const row = again.body.tracker.schools.find(
    (s: { tenantId: string }) => s.tenantId === seededTenantId,
  );
  assert.equal(row?.followUp, 'copy_sent');

  const csv = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/privacy/dpa.csv')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.ok(String(csv.text).includes('not_claimed'));
  assert.ok(String(csv.text).includes('copy_sent'));

  const unauth = await request(app.getHttpServer()).get('/api/v1/platform/cc/privacy/dpa');
  assert.ok(unauth.status === 401 || unauth.status === 403);
});

test('platform CC: restore-drill history is a lab note', async () => {
  const stamp = Date.now();
  const creds = await seedPlatformAdminWithMfa(app, host, `cc.drill.${stamp}@platform.test`);
  const session = await platformLoginSession(app, host, creds);
  const notes = `lab drill ${stamp}`;

  const rejected = await postWithSession(
    app,
    host,
    '/api/v1/platform/cc/restore-drills',
    { result: 'production_met', notes },
    session,
    400,
  );
  assert.equal(rejected.body.code, 'DRILL_RESULT_INVALID');

  const created = await postWithSession(
    app,
    host,
    '/api/v1/platform/cc/restore-drills',
    { result: 'partial', rpoMinutes: 20, rtoMinutes: 45, notes },
    session,
    201,
  );
  assert.ok(created.body.drill?.id);

  const listed = await request(app.getHttpServer())
    .get('/api/v1/platform/cc/restore-drills')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.ok(String(listed.body.scopeNote).includes('not a production recovery promise'));
  const row = listed.body.drills.find((d: { notes: string }) => d.notes === notes);
  assert.equal(row?.result, 'partial');
  assert.equal(row?.rpoMinutes, 20);
  assert.equal(row?.actorEmail, creds.email);

  const restore = await request(app.getHttpServer())
    .post('/api/v1/platform/cc/restore/execute')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .set('x-csrf-token', session.csrfToken);
  assert.equal(restore.status, 403);

  const unauth = await request(app.getHttpServer()).get('/api/v1/platform/cc/restore-drills');
  assert.ok(unauth.status === 401 || unauth.status === 403);
});
