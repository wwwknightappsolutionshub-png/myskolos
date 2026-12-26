import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import {
  activateMfaForTests,
  attendanceCalendarToday,
  createSchoolAccount,
  expireMagicLinkTokenForTests,
  expirePasswordResetTokenForTests,
  suspendSchoolAccount,
} from '@myskolos/db';
import { createHttpApp } from '../create-app.js';
import {
  TEST_ORIGIN,
  E2E_BROWSER_USER_AGENT,
  issueCsrf,
  loginSession,
  mergeCookies,
  cookieHeader,
  patchWithSession,
  postUnsafe,
  provisioningKeyHeaders,
  postWithSession,
  putWithSession,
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
let schoolA: { id: string; host: string };
let schoolB: { id: string; host: string };
const email = 'shared.parent@example.test';
const setupAdminA = 'admin.a.setup@example.test';
const setupAdminB = 'admin.b.setup@example.test';
const passwordA = 'Correct-Horse-A-99!';
const passwordB = 'Correct-Horse-B-99!';
let totpSecretA = '';
let totpSecretB = '';
/** Unique per suite run — avoids fixed-slug CreateRole / leftover-DB collisions. */
const suiteStamp = `${Date.now()}`;

before(async () => {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TEST_EXPOSE_RESET_TOKENS = '1';
  process.env.TRUSTED_HOST_SUFFIX = '.localhost';
  process.env.APP_PUBLIC_URL = TEST_ORIGIN;
  process.env.WEB_ORIGIN_ALLOWLIST = TEST_ORIGIN;
  process.env.TENANT_PROVISIONING_SECRET =
    process.env.TENANT_PROVISIONING_SECRET?.trim() ||
    'e2e_tenant_provisioning_secret_min_32_chars';
  process.env.FILE_SCANNER = 'test_fixture';
  process.env.PRIVATE_FILE_ROOT =
    process.env.PRIVATE_FILE_ROOT ?? `${process.cwd()}/.data/private-files-http-e2e`;
  env = await createTestEnv();
  const a = await env.provisioner.provision({
    displayName: 'E2E School A',
    slug: `e2e-a-${suiteStamp}`,
    primaryHost: `e2e-a-${suiteStamp}.test.localhost`,
  });
  const b = await env.provisioner.provision({
    displayName: 'E2E School B',
    slug: `e2e-b-${suiteStamp}`,
    primaryHost: `e2e-b-${suiteStamp}.test.localhost`,
  });
  schoolA = { id: a.id, host: a.primaryHost };
  schoolB = { id: b.id, host: b.primaryHost };

  app = await createHttpApp();

  const bootA = await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/auth/dev/bootstrap-admin',
    {
      email,
      password: passwordA,
      displayName: 'Parent A',
    },
    201,
  );
  const bootB = await postUnsafe(
    app,
    schoolB.host,
    '/api/v1/auth/dev/bootstrap-admin',
    {
      email,
      password: passwordB,
      displayName: 'Parent B',
    },
    201,
  );
  // Shared module admins used by many later cases — seeded here so filtered runs
  // do not depend on the school-setup test having run first (AUTH_FAILED / lockout).
  const bootSetupA = await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/auth/dev/bootstrap-admin',
    {
      email: setupAdminA,
      password: passwordA,
      displayName: 'Admin A Setup',
    },
    201,
  );
  const bootSetupB = await postUnsafe(
    app,
    schoolB.host,
    '/api/v1/auth/dev/bootstrap-admin',
    {
      email: setupAdminB,
      password: passwordB,
      displayName: 'Admin B Setup',
    },
    201,
  );

  const encryptionKey =
    process.env.APP_ENCRYPTION_KEY ?? 'local_only_replace_with_32_byte_base64_key';
  const tenantA = await env.registry.getById(schoolA.id);
  const tenantB = await env.registry.getById(schoolB.id);
  assert.ok(tenantA && tenantB);
  const mfaA = await env.connections.withTenantClient(tenantA, (client) =>
    activateMfaForTests(client, {
      accountId: bootA.body.accountId as string,
      encryptionKey,
      emailLabel: email,
    }),
  );
  const mfaB = await env.connections.withTenantClient(tenantB, (client) =>
    activateMfaForTests(client, {
      accountId: bootB.body.accountId as string,
      encryptionKey,
      emailLabel: email,
    }),
  );
  const mfaSetupA = await env.connections.withTenantClient(tenantA, (client) =>
    activateMfaForTests(client, {
      accountId: bootSetupA.body.accountId as string,
      encryptionKey,
      emailLabel: setupAdminA,
    }),
  );
  const mfaSetupB = await env.connections.withTenantClient(tenantB, (client) =>
    activateMfaForTests(client, {
      accountId: bootSetupB.body.accountId as string,
      encryptionKey,
      emailLabel: setupAdminB,
    }),
  );
  totpSecretA = mfaA.secretBase32;
  totpSecretB = mfaB.secretBase32;
  const { registerTotpSecret } = await import('./http-helpers.js');
  registerTotpSecret(schoolA.host, email, totpSecretA);
  registerTotpSecret(schoolB.host, email, totpSecretB);
  registerTotpSecret(schoolA.host, setupAdminA, mfaSetupA.secretBase32);
  registerTotpSecret(schoolB.host, setupAdminB, mfaSetupB.secretBase32);
});

after(async () => {
  if (app) {
    await app.close();
    app = undefined as unknown as INestApplication;
  }
  await new Promise((r) => setTimeout(r, 50));
  if (env) {
    await destroyTestEnv(env);
    env = undefined as unknown as TestEnv;
  }
});

function agent() {
  return request(app.getHttpServer());
}

test('HTTP login school-specific credentials and cookie flags', async () => {
  const res = await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/auth/session',
    {
      email,
      password: passwordA,
    },
    200,
  );
  assert.equal(res.body.tenantId, schoolA.id);
  assert.equal(res.body.status, 'mfa_required');
  const challengeCookie = Array.isArray(res.headers['set-cookie'])
    ? res.headers['set-cookie'].join('\n')
    : String(res.headers['set-cookie'] ?? '');
  assert.match(challengeCookie, /ms_mfa_challenge=/);
  assert.match(challengeCookie, /HttpOnly/i);
  assert.doesNotMatch(challengeCookie, /Domain=/i);
  assert.equal(res.body.sessionId, undefined);
  assert.equal(res.body.token, undefined);

  const full = await loginSession(app, schoolA.host, {
    email,
    password: passwordA,
    totpSecret: totpSecretA,
  });
  assert.equal(full.body.status, 'authenticated');
  assert.match(full.cookies, /school_session=/);
  // Cookie request-header form omits flags; flags were asserted on the challenge Set-Cookie above.
  assert.doesNotMatch(JSON.stringify(full.body), /school_session=/);
});
test('same email independent; School A session rejected by School B', async () => {
  const loginA = await loginSession(app, schoolA.host, { email, password: passwordA });

  await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/auth/session',
    {
      email,
      password: passwordB,
    },
    401,
  );

  await agent()
    .get('/api/v1/auth/me')
    .set('Host', schoolB.host)
    .set('Cookie', loginA.cookies)
    .expect(401);
});

test('unknown host and forged DB selectors fail closed', async () => {
  await postUnsafe(
    app,
    'unknown.test.localhost',
    '/api/v1/auth/session',
    {
      email,
      password: passwordA,
    },
    403,
  );

  const forgedHeaderLogin = await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/auth/session',
    { email, password: passwordA },
    200,
    { 'X-Tenant-Id': schoolB.id },
  );
  assert.equal(forgedHeaderLogin.body.tenantId, schoolA.id);

  await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/auth/session',
    { email, password: passwordA, databaseUrl: 'postgres://evil/evil' },
    403,
    { 'X-Tenant-Id': schoolB.id },
  );
});

test('logout revokes session', async () => {
  const session = await loginSession(app, schoolA.host, { email, password: passwordA });
  await agent()
    .post('/api/v1/auth/logout')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .set('x-csrf-token', session.csrfToken)
    .expect(204);
  await agent()
    .get('/api/v1/auth/me')
    .set('Host', schoolA.host)
    .set('Cookie', session.cookies)
    .expect(401);
});

test('password reset single-use and expiry', async () => {
  const reqReset = await postUnsafe(
    app,
    schoolB.host,
    '/api/v1/auth/password-reset/request',
    { email },
    204,
  );
  const token = reqReset.headers['x-test-reset-token'];
  assert.ok(typeof token === 'string' && token.length > 10);

  await postUnsafe(
    app,
    schoolB.host,
    '/api/v1/auth/password-reset/confirm',
    {
      token,
      newPassword: 'Brand-New-B-99!',
    },
    204,
  );

  await postUnsafe(
    app,
    schoolB.host,
    '/api/v1/auth/password-reset/confirm',
    {
      token,
      newPassword: 'Another-B-99!',
    },
    401,
  );

  const req2 = await postUnsafe(
    app,
    schoolB.host,
    '/api/v1/auth/password-reset/request',
    { email },
    204,
  );
  const token2 = String(req2.headers['x-test-reset-token']);
  const tenantB = await env.registry.getById(schoolB.id);
  assert.ok(tenantB);
  await env.connections.withTenantClient(tenantB, (client) =>
    expirePasswordResetTokenForTests(client, token2),
  );
  await postUnsafe(
    app,
    schoolB.host,
    '/api/v1/auth/password-reset/confirm',
    {
      token: token2,
      newPassword: 'Expired-B-99!',
    },
    401,
  );

  await postUnsafe(
    app,
    schoolB.host,
    '/api/v1/auth/dev/bootstrap-admin',
    {
      email: 'restore.b@example.test',
      password: passwordB,
      displayName: 'Restore',
    },
    201,
  );
});

test('magic link single-use; unknown email non-enumerating; still MFA-gated', async () => {
  const magicEmail = 'magic.link@example.test';
  const magicPassword = 'Magic-Link-Pass-99!';
  await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/auth/dev/bootstrap-admin',
    { email: magicEmail, password: magicPassword, displayName: 'Magic' },
    201,
  );

  await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/auth/magic-link/request',
    { email: 'nobody-here@example.test' },
    204,
  );

  const reqLink = await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/auth/magic-link/request',
    { email: magicEmail },
    204,
  );
  const token = reqLink.headers['x-test-magic-link-token'];
  assert.ok(typeof token === 'string' && token.length > 10);

  const first = await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/auth/magic-link/consume',
    { token },
    200,
  );
  assert.equal(first.body.status, 'enrollment_required');

  await postUnsafe(app, schoolA.host, '/api/v1/auth/magic-link/consume', { token }, 401);

  const req2 = await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/auth/magic-link/request',
    { email: magicEmail },
    204,
  );
  const token2 = String(req2.headers['x-test-magic-link-token']);
  const tenantA = await env.registry.getById(schoolA.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, (client) =>
    expireMagicLinkTokenForTests(client, token2),
  );
  await postUnsafe(app, schoolA.host, '/api/v1/auth/magic-link/consume', { token: token2 }, 401);
});

test('suspended school denied; suspended account denied', async () => {
  await env.provisioner.suspend(schoolA.id);
  await postUnsafe(app, schoolA.host, '/api/v1/auth/session', { email, password: passwordA }, 403);
  await env.provisioner.reactivate(schoolA.id);

  const loginRes = await loginSession(app, schoolA.host, { email, password: passwordA });
  const accountId = loginRes.body.accountId as string;
  const tenantA = await env.registry.getById(schoolA.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, (client) =>
    suspendSchoolAccount(client, accountId),
  );
  await postUnsafe(app, schoolA.host, '/api/v1/auth/session', { email, password: passwordA }, 401);
  // Restore shared suite account — leaving it suspended/locked contaminates later loginSession calls.
  await env.connections.withTenantClient(tenantA, (client) =>
    client.query(
      `UPDATE school_accounts
       SET status = 'active', login_locked_at = NULL
       WHERE id = $1`,
      [accountId],
    ),
  );
});

test('school session denied on platform routes; support grant rules', async () => {
  await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/auth/dev/bootstrap-admin',
    {
      email: 'admin.a2@example.test',
      password: passwordA,
      displayName: 'Admin A2',
    },
    201,
  );
  const session = await loginSession(app, schoolA.host, {
    email: 'admin.a2@example.test',
    password: passwordA,
  });

  await agent()
    .get('/api/v1/platform/tenants')
    .set('Host', schoolA.host)
    .set('Cookie', session.cookies)
    .expect(403);

  const stamp = Date.now();
  const reqCreds = await seedPlatformAdminWithMfa(app, schoolA.host, `req.${stamp}@platform.test`);
  const apprCreds = await seedPlatformAdminWithMfa(
    app,
    schoolA.host,
    `appr.${stamp}@platform.test`,
  );
  const platformSession = await platformLoginSession(app, schoolA.host, reqCreds);

  // Legacy header-auth is an MFA bypass and must be rejected.
  await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/platform/support-grants',
    {
      tenantId: schoolB.id,
      approverId: apprCreds.id,
      purpose: 'debug',
      ticketRef: 'T-header',
      durationMinutes: 30,
    },
    403,
    { 'x-platform-session': 'test-platform' },
  );

  // Ordinary create is pending — body approverId is not accepted / not dual-control
  const pending = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/platform/support-grants',
    {
      tenantId: schoolB.id,
      purpose: 'incident debug',
      ticketRef: 'T-ok',
      durationMinutes: 60,
      dataDomains: ['tenant_operations'],
    },
    platformSession,
    201,
  );
  assert.ok(pending.body.id);
  assert.equal(pending.body.status, 'pending');

  // Pending grant cannot assert or touch school data
  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/platform/support-grants/assert',
    { tenantId: schoolB.id, requiredDomain: 'tenant_operations' },
    platformSession,
    403,
  );
  await agent()
    .get(`/api/v1/platform/support/tenants/${schoolB.id}/overview`)
    .set('Host', schoolA.host)
    .set('Cookie', platformSession.cookies)
    .expect(403);

  // Self-approve denied
  await postWithSession(
    app,
    schoolA.host,
    `/api/v1/platform/support-grants/${pending.body.id}/approve`,
    {},
    platformSession,
    403,
  );

  const approverSession = await platformLoginSession(app, schoolA.host, apprCreds);
  const approved = await postWithSession(
    app,
    schoolA.host,
    `/api/v1/platform/support-grants/${pending.body.id}/approve`,
    {},
    approverSession,
    200,
  );
  assert.equal(approved.body.status, 'approved');

  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/platform/support-grants/assert',
    { tenantId: schoolB.id, requiredDomain: 'tenant_operations' },
    platformSession,
    200,
  );

  const overview = await agent()
    .get(`/api/v1/platform/support/tenants/${schoolB.id}/overview`)
    .set('Host', schoolA.host)
    .set('Cookie', platformSession.cookies)
    .expect(200);
  assert.equal(overview.body.tenantId, schoolB.id);
  assert.equal(typeof overview.body.accountCount, 'number');

  // Cross-tenant overview denied (grant is for schoolB only)
  await agent()
    .get(`/api/v1/platform/support/tenants/${schoolA.id}/overview`)
    .set('Host', schoolA.host)
    .set('Cookie', platformSession.cookies)
    .expect(403);

  await postWithSession(
    app,
    schoolA.host,
    `/api/v1/platform/support-grants/${pending.body.id}/revoke`,
    { reason: 'closed after verify' },
    approverSession,
    200,
  );
  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/platform/support-grants/assert',
    { tenantId: schoolB.id },
    platformSession,
    403,
  );
  await agent()
    .get(`/api/v1/platform/support/tenants/${schoolB.id}/overview`)
    .set('Host', schoolA.host)
    .set('Cookie', platformSession.cookies)
    .expect(403);
});

test('support break-glass: incident required; enforce; independent retrospective; revoke', async () => {
  const stamp = Date.now();
  const bgCreds = await seedPlatformAdminWithMfa(app, schoolA.host, `bg.${stamp}@platform.test`);
  const reviewCreds = await seedPlatformAdminWithMfa(
    app,
    schoolA.host,
    `bg.review.${stamp}@platform.test`,
  );
  const bgSession = await platformLoginSession(app, schoolA.host, bgCreds);

  // Short incident id rejected
  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/platform/support-grants',
    {
      tenantId: schoolB.id,
      purpose: 'emergency outage',
      ticketRef: 'ab',
      durationMinutes: 30,
      dataDomains: ['tenant_operations'],
      breakGlass: true,
    },
    bgSession,
    400,
  );

  const created = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/platform/support-grants',
    {
      tenantId: schoolB.id,
      purpose: 'emergency outage access',
      ticketRef: 'INC-BG-42',
      durationMinutes: 30,
      dataDomains: ['tenant_operations'],
      breakGlass: true,
    },
    bgSession,
    201,
  );
  assert.equal(created.body.status, 'approved');
  assert.equal(created.body.breakGlass, true);

  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/platform/support-grants/assert',
    { tenantId: schoolB.id, requiredDomain: 'tenant_operations' },
    bgSession,
    200,
  );
  await agent()
    .get(`/api/v1/platform/support/tenants/${schoolB.id}/overview`)
    .set('Host', schoolA.host)
    .set('Cookie', bgSession.cookies)
    .expect(200);

  // Self retrospective denied
  await postWithSession(
    app,
    schoolA.host,
    `/api/v1/platform/support-grants/${created.body.id}/retrospective-review`,
    { notes: 'self review must fail' },
    bgSession,
    403,
  );

  const reviewerSession = await platformLoginSession(app, schoolA.host, reviewCreds);
  const reviewed = await postWithSession(
    app,
    schoolA.host,
    `/api/v1/platform/support-grants/${created.body.id}/retrospective-review`,
    { notes: 'Independent review of emergency access — justified for outage.' },
    reviewerSession,
    200,
  );
  assert.equal(reviewed.body.id, created.body.id);

  // Duplicate retrospective denied
  await postWithSession(
    app,
    schoolA.host,
    `/api/v1/platform/support-grants/${created.body.id}/retrospective-review`,
    { notes: 'second review must fail' },
    reviewerSession,
    403,
  );

  await postWithSession(
    app,
    schoolA.host,
    `/api/v1/platform/support-grants/${created.body.id}/revoke`,
    { reason: 'incident closed' },
    reviewerSession,
    200,
  );
  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/platform/support-grants/assert',
    { tenantId: schoolB.id },
    bgSession,
    403,
  );
});

test('IAM-01 platform MFA: password alone denied; header-auth disabled; TOTP grants tenants', async () => {
  const email = `plat.mfa.${Date.now()}@platform.test`;
  const password = 'Platform-Admin-99!';
  const seeded = await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/platform/dev/seed-platform-account',
    { email, password },
    201,
  );

  // Password-only cannot list tenants.
  const csrfLogin = await issueCsrf(app, schoolA.host);
  const loginEnroll = await request(app.getHttpServer())
    .post('/api/v1/platform/auth/session')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', csrfLogin.cookie)
    .set('x-csrf-token', csrfLogin.token)
    .send({ email, password })
    .expect(200);
  assert.equal(loginEnroll.body.status, 'enrollment_required');
  const enrollJar = mergeCookies(csrfLogin.cookie, loginEnroll.headers['set-cookie']);
  await agent()
    .get('/api/v1/platform/tenants')
    .set('Host', schoolA.host)
    .set('Cookie', enrollJar)
    .expect(401);
  await agent()
    .get('/api/v1/platform/payment-gateways')
    .set('Host', schoolA.host)
    .set('Cookie', enrollJar)
    .expect(401);

  // Activate MFA via enroll confirm path after start.
  const csrfStart = await issueCsrf(app, schoolA.host, enrollJar);
  const start = await request(app.getHttpServer())
    .post('/api/v1/platform/auth/mfa/enroll/start')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', mergeCookies(enrollJar, csrfStart.cookie))
    .set('x-csrf-token', csrfStart.token)
    .send({})
    .expect(200);
  assert.ok(typeof start.body.secretBase32 === 'string');
  const { generatePlatformTotpCodeForTests } = await import('@myskolos/db');
  const confirmCode = generatePlatformTotpCodeForTests(start.body.secretBase32 as string);
  const csrfConfirm = await issueCsrf(app, schoolA.host, mergeCookies(enrollJar, csrfStart.cookie));
  await request(app.getHttpServer())
    .post('/api/v1/platform/auth/mfa/enroll/confirm')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', mergeCookies(enrollJar, csrfConfirm.cookie))
    .set('x-csrf-token', csrfConfirm.token)
    .send({ code: confirmCode })
    .expect(200);

  // After enroll, sessions revoked — re-login with TOTP.
  const full = await platformLoginSession(app, schoolA.host, {
    email,
    password,
    totpSecret: start.body.secretBase32 as string,
  });
  await agent()
    .get('/api/v1/platform/tenants')
    .set('Host', schoolA.host)
    .set('Cookie', full.cookies)
    .expect(200);

  // Header stub never grants access.
  await agent()
    .get('/api/v1/platform/tenants')
    .set('Host', schoolA.host)
    .set('x-platform-session', 'test-platform')
    .expect(403);

  assert.equal(full.accountId, seeded.body.id);
  // Enrollment-required cookie must not remain after full MFA login.
  assert.match(full.cookies, /platform_session=/);
});

test('onboarding rejects unauthenticated provisioner', async () => {
  const csrf = await issueCsrf(app, schoolA.host);
  const denied = await request(app.getHttpServer())
    .post('/api/v1/onboarding/schools')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('User-Agent', E2E_BROWSER_USER_AGENT)
    .set('Cookie', csrf.cookie)
    .set('x-csrf-token', csrf.token)
    .send({
      displayName: 'E2E Denied School',
      slug: 'e2e-denied',
      primaryHost: 'e2e-denied.test.localhost',
    })
    .expect(403);
  assert.equal(denied.body.code, 'PROVISIONING_AUTH_REQUIRED');
});

test('onboarding provisions ACTIVE school and fails closed on bad host', async () => {
  const prov = provisioningKeyHeaders();
  const created = await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/onboarding/schools',
    {
      displayName: 'E2E Onboard School',
      slug: `e2e-onboard-${suiteStamp}`,
      primaryHost: `e2e-onboard-${suiteStamp}.test.localhost`,
    },
    201,
    prov,
  );
  assert.equal(created.body.lifecycleState, 'ACTIVE');
  assert.ok(created.body.tenantId);

  await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/onboarding/schools',
    {
      displayName: 'Bad',
      slug: `e2e-bad-${suiteStamp}`,
      primaryHost: 'evil.example.com',
    },
    400,
    prov,
  );
});

test('credential POST rejects scripted user agents', async () => {
  const csrf = await issueCsrf(app, schoolA.host);
  const res = await agent()
    .post('/api/v1/auth/session')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('User-Agent', 'curl/8.4.0')
    .set('Cookie', csrf.cookie)
    .set('x-csrf-token', csrf.token)
    .send({ email, password: passwordA })
    .expect(403);
  assert.equal(res.body.code, 'AUTOMATED_CLIENT_DENIED');
});

test('CSRF rejects missing token and invalid Origin', async () => {
  const csrf = await issueCsrf(app, schoolA.host);
  await agent()
    .post('/api/v1/auth/session')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('User-Agent', E2E_BROWSER_USER_AGENT)
    .set('Cookie', csrf.cookie)
    .send({ email, password: passwordA })
    .expect(403);

  await agent()
    .post('/api/v1/auth/session')
    .set('Host', schoolA.host)
    .set('Origin', 'https://evil.example')
    .set('User-Agent', E2E_BROWSER_USER_AGENT)
    .set('Cookie', csrf.cookie)
    .set('x-csrf-token', csrf.token)
    .send({ email, password: passwordA })
    .expect(403);

  await agent()
    .post('/api/v1/auth/session')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('User-Agent', E2E_BROWSER_USER_AGENT)
    .set('Cookie', csrf.cookie)
    .set('x-csrf-token', 'definitely-not-valid-token')
    .send({ email, password: passwordA })
    .expect(403);
});

test('school setup requires session; admin can persist profile; cross-tenant denied', async () => {
  await agent().get('/api/v1/school/setup').set('Host', schoolB.host).expect(401);

  const session = await loginSession(app, schoolB.host, {
    email: setupAdminB,
    password: passwordB,
  });

  const setup = await agent()
    .get('/api/v1/school/setup')
    .set('Host', schoolB.host)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.equal(setup.body.tenantId, schoolB.id);
  assert.ok(Array.isArray(setup.body.checklist));

  const patched = await patchWithSession(
    app,
    schoolB.host,
    '/api/v1/school/profile',
    {
      displayName: 'E2E School B Updated',
      schoolCode: 'E2EB',
      phone: '+2348000000000',
      countryCode: 'NG',
    },
    session,
    200,
  );
  assert.equal(patched.body.profile.displayName, 'E2E School B Updated');

  const again = await agent()
    .get('/api/v1/school/setup')
    .set('Host', schoolB.host)
    .set('Cookie', session.cookies)
    .expect(200);
  assert.equal(again.body.profile.displayName, 'E2E School B Updated');
  const profileStep = again.body.checklist.find(
    (i: { code: string }) => i.code === 'school_profile',
  );
  assert.equal(profileStep.status, 'complete');

  const sessionA = await loginSession(app, schoolA.host, {
    email: setupAdminA,
    password: passwordA,
  });
  await agent()
    .get('/api/v1/school/setup')
    .set('Host', schoolB.host)
    .set('Cookie', sessionA.cookies)
    .expect(401);

  await patchWithSession(
    app,
    schoolB.host,
    '/api/v1/school/profile',
    { displayName: 'Steal B', schoolCode: 'X', phone: '1' },
    sessionA,
    401,
  );
});

test('forwarded host mismatch with school Host fails closed', async () => {
  // Uses suite-seeded setup admin (not shared.parent) so account-suspend cases cannot contaminate.
  const session = await loginSession(app, schoolA.host, {
    email: setupAdminA,
    password: passwordA,
  });
  await agent()
    .get('/api/v1/auth/me')
    .set('Host', schoolA.host)
    .set('X-Forwarded-Host', schoolB.host)
    .set('Cookie', session.cookies)
    .expect(403);
});

test('school login suspends email 12h after 3 failed attempts in window', async () => {
  const { SCHOOL_LOGIN_MAX_FAILED_ATTEMPTS } = await import('@myskolos/db');
  const targetEmail = `ratelimit.${Date.now()}@example.test`;
  await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/auth/dev/bootstrap-admin',
    {
      email: targetEmail,
      password: passwordA,
      displayName: 'Rate Limit Target',
    },
    201,
  );
  for (let i = 0; i < SCHOOL_LOGIN_MAX_FAILED_ATTEMPTS - 1; i += 1) {
    await postUnsafe(
      app,
      schoolA.host,
      '/api/v1/auth/session',
      { email: targetEmail, password: 'Wrong-Password-Never-99!' },
      401,
    );
  }
  const locked = await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/auth/session',
    { email: targetEmail, password: 'Wrong-Password-Never-99!' },
    403,
  );
  assert.equal(locked.body.code, 'AUTH_LOGIN_LOCKED');

  const stillLocked = await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/auth/session',
    { email: targetEmail, password: passwordA },
    403,
  );
  assert.equal(stillLocked.body.code, 'AUTH_LOGIN_LOCKED');
});

test('security headers present on API responses', async () => {
  const res = await agent().get('/api/v1/auth/csrf').set('Host', schoolA.host).expect(200);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.equal(res.headers['x-frame-options'], 'DENY');
  assert.ok(String(res.headers['content-security-policy'] ?? '').includes("default-src 'none'"));
  assert.equal(res.headers['strict-transport-security'], undefined);
});

test('academic years/grades/classes are tenant-bound and validated', async () => {
  const sessionA = await loginSession(app, schoolA.host, {
    email: 'admin.a.setup@example.test',
    password: passwordA,
  });
  const sessionB = await loginSession(app, schoolB.host, {
    email: 'admin.b.setup@example.test',
    password: passwordB,
  });

  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/academic-years',
    { name: '2025/2026', startsOn: '2026-09-01', endsOn: '2025-07-01' },
    sessionA,
    400,
  );

  const year = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/academic-years',
    { name: 'AY-A-2026', startsOn: '2026-09-01', endsOn: '2027-07-31' },
    sessionA,
    201,
  );
  const yearId = year.body.academicYear.id as string;

  const grade = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/grade-levels',
    {
      code: `E2E-JSS1-${suiteStamp.slice(-4)}`,
      displayName: 'Junior Secondary 1',
      educationStage: 'JSS',
      sequenceNo: 90,
    },
    sessionA,
    201,
  );
  const gradeId = grade.body.gradeLevel.id as string;

  const klass = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/classes',
    { academicYearId: yearId, gradeLevelId: gradeId, name: 'JSS1 A' },
    sessionA,
    201,
  );
  assert.ok(klass.body.class.id);

  // School B cannot list School A years by forging IDs on School B host (empty/other list)
  const bYears = await agent()
    .get('/api/v1/school/academic-years')
    .set('Host', schoolB.host)
    .set('Cookie', sessionB.cookies)
    .expect(200);
  assert.ok(
    !(bYears.body.academicYears as Array<{ name: string }>).some((y) => y.name === 'AY-A-2026'),
  );

  // School B session cannot mutate School A academic routes (wrong host → 401)
  await agent()
    .post('/api/v1/school/academic-years')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', sessionB.cookies)
    .set('x-csrf-token', sessionB.csrfToken)
    .send({ name: 'Stolen', startsOn: '2026-01-01', endsOn: '2026-12-31' })
    .expect(401);

  // Duplicate year name rejected (ACADEMIC_YEAR_DUPLICATE → 409)
  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/academic-years',
    { name: 'AY-A-2026', startsOn: '2026-09-01', endsOn: '2027-07-31' },
    sessionA,
    409,
  );

  const term = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/academic-terms',
    {
      academicYearId: yearId,
      name: 'Term 1',
      startsOn: '2026-09-01',
      endsOn: '2026-12-15',
      sequenceNo: 1,
    },
    sessionA,
    201,
  );
  const termId = term.body.academicTerm.id as string;
  const termGet = await agent()
    .get(`/api/v1/school/academic-terms/${termId}`)
    .set('Host', schoolA.host)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  assert.equal(termGet.body.academicTerm.name, 'Term 1');

  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/academic-terms',
    {
      academicYearId: yearId,
      name: 'Overlap',
      startsOn: '2026-12-01',
      endsOn: '2027-03-01',
      sequenceNo: 2,
    },
    sessionA,
    400,
  );
  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/academic-terms',
    {
      academicYearId: yearId,
      name: 'Outside',
      startsOn: '2025-01-01',
      endsOn: '2025-03-01',
      sequenceNo: 2,
    },
    sessionA,
    400,
  );

  const subject = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/subjects',
    { code: 'MTH', name: 'Mathematics', subjectGroup: 'Core' },
    sessionA,
    201,
  );
  const subjectId = subject.body.subject.id as string;
  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/subjects',
    { code: 'mth', name: 'Maths duplicate' },
    sessionA,
    409,
  );

  const offering = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/class-subject-offerings',
    { classGroupId: klass.body.class.id, subjectId },
    sessionA,
    201,
  );
  assert.ok(offering.body.offering.id);
  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/class-subject-offerings',
    { classGroupId: klass.body.class.id, subjectId },
    sessionA,
    409,
  );

  await patchWithSession(
    app,
    schoolA.host,
    `/api/v1/school/subjects/${subjectId}`,
    { active: false },
    sessionA,
    200,
  );
  const stillOffered = await agent()
    .get('/api/v1/school/class-subject-offerings')
    .set('Host', schoolA.host)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  assert.equal(
    (stillOffered.body.offerings as Array<{ subjectId: string }>).some(
      (o) => o.subjectId === subjectId,
    ),
    true,
  );

  await patchWithSession(
    app,
    schoolA.host,
    `/api/v1/school/academic-terms/${termId}`,
    { status: 'closed' },
    sessionA,
    200,
  );
  await patchWithSession(
    app,
    schoolA.host,
    `/api/v1/school/academic-terms/${termId}`,
    { status: 'active' },
    sessionA,
    400,
  );

  const bTerms = await agent()
    .get('/api/v1/school/academic-terms')
    .set('Host', schoolB.host)
    .set('Cookie', sessionB.cookies)
    .expect(200);
  assert.equal((bTerms.body.academicTerms as unknown[]).length, 0);
  const bSubjects = await agent()
    .get('/api/v1/school/subjects')
    .set('Host', schoolB.host)
    .set('Cookie', sessionB.cookies)
    .expect(200);
  assert.ok(
    !(bSubjects.body.subjects as Array<{ code: string }>).some(
      (s) => s.code.toLowerCase() === 'mth',
    ),
  );

  await agent()
    .post('/api/v1/school/academic-terms')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', sessionA.cookies)
    .send({
      academicYearId: yearId,
      name: 'No CSRF',
      startsOn: '2027-01-01',
      endsOn: '2027-03-01',
      sequenceNo: 9,
    })
    .expect(403);
});

test('admissions, enrolment conversion and students are tenant-bound', async () => {
  const sessionA = await loginSession(app, schoolA.host, {
    email: 'admin.a.setup@example.test',
    password: passwordA,
  });
  const sessionB = await loginSession(app, schoolB.host, {
    email: 'admin.b.setup@example.test',
    password: passwordB,
  });
  const tenantA = await env.registry.getById(schoolA.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, (client) =>
    createSchoolAccount(client, {
      email: 'teacher.adm@example.test',
      password: 'Teacher-Pass-99!',
      displayName: 'Teacher Adm',
      roleId: 'teacher',
    }),
  );
  const teacher = await loginSession(app, schoolA.host, {
    email: 'teacher.adm@example.test',
    password: 'Teacher-Pass-99!',
  });

  const year = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/academic-years',
    { name: 'ADM-AY-2026', startsOn: '2026-09-01', endsOn: '2027-07-31' },
    sessionA,
    201,
  );
  const yearId = year.body.academicYear.id as string;
  const grade = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/grade-levels',
    {
      code: 'ADM1',
      displayName: 'Admissions Grade',
      educationStage: 'JSS',
      sequenceNo: 41,
    },
    sessionA,
    201,
  );
  const klass = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/classes',
    {
      academicYearId: yearId,
      gradeLevelId: grade.body.gradeLevel.id,
      name: 'ADM 1A',
    },
    sessionA,
    201,
  );
  const classId = klass.body.class.id as string;

  const guardian = {
    givenName: 'Chidi',
    familyName: 'Okeke',
    relationship: 'father',
    email: `chidi.adm.${Date.now()}@example.test`,
  };
  const created = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/admissions/applications',
    {
      academicYearId: yearId,
      givenName: 'Adaeze',
      familyName: 'Okeke',
      dateOfBirth: '2015-04-12',
      guardian,
    },
    sessionA,
    201,
  );
  const applicationId = created.body.application.id as string;
  assert.match(created.body.application.applicationNumber as string, /^APP-2026-\d{4}$/);

  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/admissions/applications',
    {
      academicYearId: yearId,
      givenName: 'Adaeze',
      familyName: 'Okeke',
      dateOfBirth: '2015-04-12',
      guardian,
    },
    sessionA,
    403,
  );

  await patchWithSession(
    app,
    schoolA.host,
    `/api/v1/admissions/applications/${applicationId}`,
    { status: 'enrolled' },
    sessionA,
    403,
  );

  await postWithSession(
    app,
    schoolA.host,
    `/api/v1/admissions/applications/${applicationId}/enrol`,
    { classGroupId: classId },
    sessionA,
    403,
  );

  await postWithSession(
    app,
    schoolA.host,
    `/api/v1/admissions/applications/${applicationId}/decision`,
    { decision: 'review' },
    sessionA,
    200,
  );
  await postWithSession(
    app,
    schoolA.host,
    `/api/v1/admissions/applications/${applicationId}/decision`,
    { decision: 'offer' },
    sessionA,
    200,
  );
  await postWithSession(
    app,
    schoolA.host,
    `/api/v1/admissions/applications/${applicationId}/decision`,
    { decision: 'accept' },
    sessionA,
    200,
  );

  await postWithSession(
    app,
    schoolA.host,
    `/api/v1/admissions/applications/${applicationId}/enrol`,
    { classGroupId: '00000000-0000-4000-8000-000000000099' },
    sessionA,
    403,
  );

  const enrolled = await postWithSession(
    app,
    schoolA.host,
    `/api/v1/admissions/applications/${applicationId}/enrol`,
    { classGroupId: classId },
    sessionA,
    201,
  );
  const studentId = enrolled.body.student.id as string;
  assert.match(enrolled.body.student.admissionNumber as string, /^STU-2026-\d{4}$/);
  assert.equal(enrolled.body.application.status, 'enrolled');

  await postWithSession(
    app,
    schoolA.host,
    `/api/v1/admissions/applications/${applicationId}/enrol`,
    { classGroupId: classId },
    sessionA,
    403,
  );

  await agent()
    .post('/api/v1/admissions/applications')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', sessionA.cookies)
    .send({
      academicYearId: yearId,
      givenName: 'NoCsrf',
      familyName: 'Child',
      dateOfBirth: '2015-01-01',
      guardian,
    })
    .expect(403);

  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/admissions/applications',
    {
      academicYearId: yearId,
      givenName: 'Teacher',
      familyName: 'Blocked',
      dateOfBirth: '2015-01-01',
      guardian,
    },
    teacher,
    403,
  );

  const bList = await agent()
    .get('/api/v1/admissions/applications')
    .set('Host', schoolB.host)
    .set('Cookie', sessionB.cookies)
    .expect(200);
  assert.equal(
    (bList.body.applications as Array<{ id: string }>).some((a) => a.id === applicationId),
    false,
  );
  await agent()
    .get(`/api/v1/admissions/applications/${applicationId}`)
    .set('Host', schoolB.host)
    .set('Cookie', sessionB.cookies)
    .expect(403);
  await agent()
    .get(`/api/v1/students/${studentId}`)
    .set('Host', schoolB.host)
    .set('Cookie', sessionB.cookies)
    .expect(403);

  await agent()
    .post(`/api/v1/students/${studentId}/guardians`)
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', sessionB.cookies)
    .set('x-csrf-token', sessionB.csrfToken)
    .send({
      givenName: 'Forged',
      familyName: 'Guardian',
      relationship: 'other',
    })
    .expect(401);

  const aStudent = await agent()
    .get(`/api/v1/students/${studentId}`)
    .set('Host', schoolA.host)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  assert.ok((aStudent.body.guardians as unknown[]).length >= 1);
  assert.ok((aStudent.body.enrolments as unknown[]).length >= 1);

  await patchWithSession(
    app,
    schoolA.host,
    `/api/v1/students/${studentId}`,
    { status: 'inactive' },
    sessionA,
    200,
  );
  const afterInactive = await agent()
    .get(`/api/v1/students/${studentId}`)
    .set('Host', schoolA.host)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  assert.equal(afterInactive.body.student.status, 'inactive');
  assert.equal((afterInactive.body.enrolments as unknown[]).length, 1);
});

test('attendance registers are enrolment-scoped, CSRF-protected and admin-only', async () => {
  const sessionA = await loginSession(app, schoolA.host, {
    email: 'admin.a.setup@example.test',
    password: passwordA,
  });
  const sessionB = await loginSession(app, schoolB.host, {
    email: 'admin.b.setup@example.test',
    password: passwordB,
  });
  const tenantA = await env.registry.getById(schoolA.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, (client) =>
    createSchoolAccount(client, {
      email: 'teacher.att@example.test',
      password: 'Teacher-Pass-99!',
      displayName: 'Teacher Att',
      roleId: 'teacher',
    }),
  );
  const teacher = await loginSession(app, schoolA.host, {
    email: 'teacher.att@example.test',
    password: 'Teacher-Pass-99!',
  });

  const year = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/academic-years',
    { name: 'ATT-AY-2026', startsOn: '2026-09-01', endsOn: '2027-07-31' },
    sessionA,
    201,
  );
  const yearId = year.body.academicYear.id as string;
  const grade = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/grade-levels',
    {
      code: 'ATT1',
      displayName: 'Attendance Grade',
      educationStage: 'JSS',
      sequenceNo: 51,
    },
    sessionA,
    201,
  );
  const classA = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/classes',
    { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'ATT 1A' },
    sessionA,
    201,
  );
  const classB = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/classes',
    { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'ATT 1B' },
    sessionA,
    201,
  );
  const classAId = classA.body.class.id as string;
  const classBId = classB.body.class.id as string;

  const stu1 = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/students',
    {
      academicYearId: yearId,
      classGroupId: classAId,
      givenName: 'Ada',
      familyName: 'Attone',
      dateOfBirth: '2015-01-01',
      guardian: {
        givenName: 'G1',
        familyName: 'Attone',
        relationship: 'mother',
        email: `g1.att.${Date.now()}@example.test`,
      },
    },
    sessionA,
    201,
  );
  const stu2 = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/students',
    {
      academicYearId: yearId,
      classGroupId: classAId,
      givenName: 'Bola',
      familyName: 'Atttwo',
      dateOfBirth: '2015-02-02',
      guardian: {
        givenName: 'G2',
        familyName: 'Atttwo',
        relationship: 'father',
        email: `g2.att.${Date.now()}@example.test`,
      },
    },
    sessionA,
    201,
  );
  const other = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/students',
    {
      academicYearId: yearId,
      classGroupId: classBId,
      givenName: 'Chika',
      familyName: 'Otherclass',
      dateOfBirth: '2015-03-03',
      guardian: {
        givenName: 'G3',
        familyName: 'Otherclass',
        relationship: 'guardian',
        email: `g3.att.${Date.now()}@example.test`,
      },
    },
    sessionA,
    201,
  );
  const id1 = stu1.body.student.id as string;
  const id2 = stu2.body.student.id as string;
  const otherId = other.body.student.id as string;
  const date = attendanceCalendarToday();

  const roster = await agent()
    .get(`/api/v1/attendance/sessions?classGroupId=${classAId}&date=${date}`)
    .set('Host', schoolA.host)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  const pupils = roster.body.register.pupils as Array<{ studentId: string }>;
  assert.equal(pupils.length, 2);
  assert.equal(
    pupils.some((p) => p.studentId === otherId),
    false,
  );

  await putWithSession(
    app,
    schoolA.host,
    '/api/v1/attendance/sessions',
    { classGroupId: classAId, date, records: [{ studentId: otherId, status: 'present' }] },
    sessionA,
    403,
  );
  // Invalid enum is rejected at contract layer (fail-closed) before register authz.
  await putWithSession(
    app,
    schoolA.host,
    '/api/v1/attendance/sessions',
    { classGroupId: classAId, date, records: [{ studentId: id1, status: 'half-day' }] },
    sessionA,
    400,
  );

  const saved = await putWithSession(
    app,
    schoolA.host,
    '/api/v1/attendance/sessions',
    {
      classGroupId: classAId,
      date,
      records: [
        { studentId: id1, status: 'present' },
        { studentId: id2, status: 'absent' },
      ],
    },
    sessionA,
    200,
  );
  assert.equal(saved.body.register.summary.present, 1);
  assert.equal(saved.body.register.summary.absent, 1);

  const again = await agent()
    .get(`/api/v1/attendance/sessions?classGroupId=${classAId}&date=${date}`)
    .set('Host', schoolA.host)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  assert.equal(again.body.register.summary.present, 1);

  const hist = await agent()
    .get(`/api/v1/attendance/students/${id1}/history`)
    .set('Host', schoolA.host)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  assert.equal((hist.body.history as unknown[]).length, 1);

  await agent()
    .put('/api/v1/attendance/sessions')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', sessionA.cookies)
    .send({
      classGroupId: classAId,
      date,
      records: [{ studentId: id1, status: 'late' }],
    })
    .expect(403);

  await putWithSession(
    app,
    schoolA.host,
    '/api/v1/attendance/sessions',
    {
      classGroupId: classAId,
      date,
      records: [{ studentId: id1, status: 'late' }],
    },
    teacher,
    403,
  );
  await agent()
    .get(`/api/v1/attendance/sessions?classGroupId=${classAId}&date=${date}`)
    .set('Host', schoolA.host)
    .set('Cookie', teacher.cookies)
    .expect(403);

  await agent()
    .get(`/api/v1/attendance/sessions?classGroupId=${classAId}&date=${date}`)
    .set('Host', schoolB.host)
    .set('Cookie', sessionB.cookies)
    .expect(403);
});

test('form-teacher assignments gate attendance; teaching assignment does not', async () => {
  const sessionA = await loginSession(app, schoolA.host, {
    email: 'admin.a.setup@example.test',
    password: passwordA,
  });
  const sessionB = await loginSession(app, schoolB.host, {
    email: 'admin.b.setup@example.test',
    password: passwordB,
  });
  const tenantA = await env.registry.getById(schoolA.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, (client) =>
    createSchoolAccount(client, {
      email: 'teacher.form@example.test',
      password: 'Teacher-Pass-99!',
      displayName: 'Form Teacher',
      roleId: 'teacher',
    }),
  );
  await env.connections.withTenantClient(tenantA, (client) =>
    createSchoolAccount(client, {
      email: 'teacher.subj@example.test',
      password: 'Teacher-Pass-99!',
      displayName: 'Subject Teacher',
      roleId: 'teacher',
    }),
  );
  const formTeacher = await loginSession(app, schoolA.host, {
    email: 'teacher.form@example.test',
    password: 'Teacher-Pass-99!',
  });
  const subjectTeacher = await loginSession(app, schoolA.host, {
    email: 'teacher.subj@example.test',
    password: 'Teacher-Pass-99!',
  });

  const year = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/academic-years',
    { name: 'ASG-AY-2026', startsOn: '2026-09-01', endsOn: '2027-07-31' },
    sessionA,
    201,
  );
  const yearId = year.body.academicYear.id as string;
  const grade = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/grade-levels',
    {
      code: 'ASG1',
      displayName: 'Assign Grade',
      educationStage: 'JSS',
      sequenceNo: 71,
    },
    sessionA,
    201,
  );
  const classA = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/classes',
    { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'ASG 1A' },
    sessionA,
    201,
  );
  const classB = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/classes',
    { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'ASG 1B' },
    sessionA,
    201,
  );
  const classAId = classA.body.class.id as string;
  const classBId = classB.body.class.id as string;
  const subject = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/subjects',
    { code: `ASG${Date.now().toString().slice(-4)}`, name: 'Mathematics' },
    sessionA,
    201,
  );
  const offering = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/class-subject-offerings',
    { classGroupId: classAId, subjectId: subject.body.subject.id },
    sessionA,
    201,
  );
  const stu = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/students',
    {
      academicYearId: yearId,
      classGroupId: classAId,
      givenName: 'Ife',
      familyName: 'Asg',
      dateOfBirth: '2015-01-01',
      guardian: {
        givenName: 'G',
        familyName: 'Asg',
        relationship: 'mother',
        email: `g.asg.${Date.now()}@example.test`,
      },
    },
    sessionA,
    201,
  );
  const studentId = stu.body.student.id as string;
  const date = attendanceCalendarToday();

  const staffList = await agent()
    .get('/api/v1/staff')
    .set('Host', schoolA.host)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  const formAccount = (staffList.body.teacherAccounts as Array<{ id: string; email: string }>).find(
    (a) => a.email === 'teacher.form@example.test',
  );
  const subjAccount = (staffList.body.teacherAccounts as Array<{ id: string; email: string }>).find(
    (a) => a.email === 'teacher.subj@example.test',
  );
  assert.ok(formAccount && subjAccount);

  const formStaff = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/staff',
    { givenName: 'Ada', familyName: 'Form', accountId: formAccount.id },
    sessionA,
    201,
  );
  const subjStaff = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/staff',
    { givenName: 'Bola', familyName: 'Subject', accountId: subjAccount.id },
    sessionA,
    201,
  );

  await agent()
    .post('/api/v1/form-teacher-assignments')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', sessionA.cookies)
    .send({
      staffProfileId: formStaff.body.staff.id,
      classGroupId: classAId,
      startsOn: '2026-09-01',
    })
    .expect(403);

  const assigned = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/form-teacher-assignments',
    {
      staffProfileId: formStaff.body.staff.id,
      classGroupId: classAId,
      startsOn: '2026-09-01',
    },
    sessionA,
    201,
  );
  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/teaching-assignments',
    {
      staffProfileId: subjStaff.body.staff.id,
      classSubjectOfferingId: offering.body.offering.id,
      startsOn: '2026-09-01',
    },
    sessionA,
    201,
  );

  const teacherClasses = await agent()
    .get('/api/v1/attendance/classes')
    .set('Host', schoolA.host)
    .set('Cookie', formTeacher.cookies)
    .expect(200);
  const classIds = (teacherClasses.body.classes as Array<{ id: string }>).map((c) => c.id);
  assert.equal(classIds.includes(classAId), true);
  assert.equal(classIds.includes(classBId), false);

  await agent()
    .get(`/api/v1/attendance/sessions?classGroupId=${classAId}&date=${date}`)
    .set('Host', schoolA.host)
    .set('Cookie', formTeacher.cookies)
    .expect(200);
  await putWithSession(
    app,
    schoolA.host,
    '/api/v1/attendance/sessions',
    { classGroupId: classAId, date, records: [{ studentId, status: 'present' }] },
    formTeacher,
    200,
  );
  await agent()
    .get(`/api/v1/attendance/sessions?classGroupId=${classBId}&date=${date}`)
    .set('Host', schoolA.host)
    .set('Cookie', formTeacher.cookies)
    .expect(403);
  await agent()
    .get(`/api/v1/attendance/sessions?classGroupId=${classAId}&date=${date}`)
    .set('Host', schoolA.host)
    .set('Cookie', subjectTeacher.cookies)
    .expect(403);

  await patchWithSession(
    app,
    schoolA.host,
    `/api/v1/form-teacher-assignments/${assigned.body.assignment.id}`,
    { status: 'ended', endsOn: '2026-11-01' },
    sessionA,
    200,
  );
  await agent()
    .get(`/api/v1/attendance/sessions?classGroupId=${classAId}&date=${date}`)
    .set('Host', schoolA.host)
    .set('Cookie', formTeacher.cookies)
    .expect(403);

  await putWithSession(
    app,
    schoolA.host,
    '/api/v1/attendance/sessions',
    { classGroupId: classAId, date, records: [{ studentId, status: 'late' }] },
    sessionA,
    200,
  );

  await agent()
    .get(`/api/v1/form-teacher-assignments/${assigned.body.assignment.id}`)
    .set('Host', schoolB.host)
    .set('Cookie', sessionB.cookies)
    .expect(403);
  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/form-teacher-assignments',
    {
      staffProfileId: formStaff.body.staff.id,
      classGroupId: classAId,
      startsOn: '2026-09-01',
    },
    formTeacher,
    403,
  );
});

test('ASM-01 teaching assignment gates assessments; form teacher and School B denied', async () => {
  const sessionA = await loginSession(app, schoolA.host, {
    email: 'admin.a.setup@example.test',
    password: passwordA,
  });
  const sessionB = await loginSession(app, schoolB.host, {
    email: 'admin.b.setup@example.test',
    password: passwordB,
  });
  const tenantA = await env.registry.getById(schoolA.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, (client) =>
    createSchoolAccount(client, {
      email: 'teacher.asm@example.test',
      password: 'Teacher-Pass-99!',
      displayName: 'Asm Teacher',
      roleId: 'teacher',
    }),
  );
  await env.connections.withTenantClient(tenantA, (client) =>
    createSchoolAccount(client, {
      email: 'teacher.form.asm@example.test',
      password: 'Teacher-Pass-99!',
      displayName: 'Asm Form',
      roleId: 'teacher',
    }),
  );
  const subjectTeacher = await loginSession(app, schoolA.host, {
    email: 'teacher.asm@example.test',
    password: 'Teacher-Pass-99!',
  });
  const formTeacher = await loginSession(app, schoolA.host, {
    email: 'teacher.form.asm@example.test',
    password: 'Teacher-Pass-99!',
  });

  const year = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/academic-years',
    { name: 'ASM-AY-2026', startsOn: '2026-09-01', endsOn: '2027-07-31' },
    sessionA,
    201,
  );
  const yearId = year.body.academicYear.id as string;
  const term = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/academic-terms',
    {
      academicYearId: yearId,
      name: 'Term 1',
      startsOn: '2026-09-01',
      endsOn: '2026-12-15',
      sequenceNo: 1,
    },
    sessionA,
    201,
  );
  const termId = term.body.academicTerm.id as string;
  const grade = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/grade-levels',
    {
      code: 'ASM1',
      displayName: 'Assess Grade',
      educationStage: 'JSS',
      sequenceNo: 82,
    },
    sessionA,
    201,
  );
  const classA = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/classes',
    { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'ASM 1A' },
    sessionA,
    201,
  );
  const classB = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/classes',
    { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'ASM 1B' },
    sessionA,
    201,
  );
  const classAId = classA.body.class.id as string;
  const subject = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/subjects',
    { code: `ASM${Date.now().toString().slice(-4)}`, name: 'English' },
    sessionA,
    201,
  );
  const offeringA = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/class-subject-offerings',
    { classGroupId: classAId, subjectId: subject.body.subject.id },
    sessionA,
    201,
  );
  const offeringB = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/class-subject-offerings',
    { classGroupId: classB.body.class.id, subjectId: subject.body.subject.id },
    sessionA,
    201,
  );
  const stu = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/students',
    {
      academicYearId: yearId,
      classGroupId: classAId,
      givenName: 'Chika',
      familyName: 'Asm',
      dateOfBirth: '2015-04-12',
      guardian: {
        givenName: 'G',
        familyName: 'Asm',
        relationship: 'mother',
        email: `g.asm.${Date.now()}@example.test`,
      },
    },
    sessionA,
    201,
  );
  const studentId = stu.body.student.id as string;

  const staffList = await agent()
    .get('/api/v1/staff')
    .set('Host', schoolA.host)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  const teachAccount = (
    staffList.body.teacherAccounts as Array<{ id: string; email: string }>
  ).find((a) => a.email === 'teacher.asm@example.test');
  const formAccount = (staffList.body.teacherAccounts as Array<{ id: string; email: string }>).find(
    (a) => a.email === 'teacher.form.asm@example.test',
  );
  assert.ok(teachAccount && formAccount);
  const teachStaff = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/staff',
    { givenName: 'Ada', familyName: 'Asm', accountId: teachAccount.id },
    sessionA,
    201,
  );
  const formStaff = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/staff',
    { givenName: 'Bola', familyName: 'FormAsm', accountId: formAccount.id },
    sessionA,
    201,
  );
  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/teaching-assignments',
    {
      staffProfileId: teachStaff.body.staff.id,
      classSubjectOfferingId: offeringA.body.offering.id,
      startsOn: '2026-09-01',
    },
    sessionA,
    201,
  );
  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/form-teacher-assignments',
    {
      staffProfileId: formStaff.body.staff.id,
      classGroupId: classAId,
      startsOn: '2026-09-01',
    },
    sessionA,
    201,
  );

  await agent()
    .post('/api/v1/assessments')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', sessionA.cookies)
    .send({
      classSubjectOfferingId: offeringA.body.offering.id,
      academicTermId: termId,
      title: 'No CSRF',
      assessmentType: 'test',
      maxScore: 40,
      status: 'open',
    })
    .expect(403);

  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/assessments',
    {
      classSubjectOfferingId: offeringA.body.offering.id,
      academicTermId: termId,
      title: 'Form denied',
      assessmentType: 'test',
      maxScore: 40,
      status: 'open',
    },
    formTeacher,
    403,
  );

  const created = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/assessments',
    {
      classSubjectOfferingId: offeringA.body.offering.id,
      academicTermId: termId,
      title: 'Mid-term',
      assessmentType: 'test',
      maxScore: 40,
      status: 'open',
    },
    subjectTeacher,
    201,
  );
  const assessmentId = created.body.assessment.id as string;
  assert.equal(created.body.assessment.maxScore, 40);

  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/assessments',
    {
      classSubjectOfferingId: offeringB.body.offering.id,
      academicTermId: termId,
      title: 'Unassigned',
      assessmentType: 'test',
      maxScore: 40,
      status: 'open',
    },
    subjectTeacher,
    403,
  );

  const book = await agent()
    .get(`/api/v1/assessments/${assessmentId}/scores`)
    .set('Host', schoolA.host)
    .set('Cookie', subjectTeacher.cookies)
    .expect(200);
  assert.equal(book.body.missing, 1);
  assert.equal(book.body.pupils[0].score, null);

  await putWithSession(
    app,
    schoolA.host,
    `/api/v1/assessments/${assessmentId}/scores`,
    { records: [{ studentId, score: 50 }] },
    subjectTeacher,
    403,
  );
  const afterInvalid = await agent()
    .get(`/api/v1/assessments/${assessmentId}/scores`)
    .set('Host', schoolA.host)
    .set('Cookie', subjectTeacher.cookies)
    .expect(200);
  assert.equal(afterInvalid.body.pupils[0].score, null);

  const saved = await putWithSession(
    app,
    schoolA.host,
    `/api/v1/assessments/${assessmentId}/scores`,
    { records: [{ studentId, score: 28 }] },
    subjectTeacher,
    200,
  );
  assert.equal(saved.body.pupils[0].score, 28);
  assert.equal(saved.body.missing, 0);

  await agent()
    .get(`/api/v1/assessments/${assessmentId}/scores`)
    .set('Host', schoolA.host)
    .set('Cookie', formTeacher.cookies)
    .expect(403);
  await agent()
    .get(`/api/v1/assessments/${assessmentId}/scores`)
    .set('Host', schoolB.host)
    .set('Cookie', sessionB.cookies)
    .expect(403);

  const teachingList = await agent()
    .get('/api/v1/teaching-assignments')
    .set('Host', schoolA.host)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  const teaching = (
    teachingList.body.assignments as Array<{
      id: string;
      classSubjectOfferingId: string;
    }>
  ).find((a) => a.classSubjectOfferingId === offeringA.body.offering.id);
  assert.ok(teaching);
  await patchWithSession(
    app,
    schoolA.host,
    `/api/v1/teaching-assignments/${teaching.id}`,
    { status: 'ended', endsOn: '2026-10-01' },
    sessionA,
    200,
  );
  await agent()
    .get(`/api/v1/assessments/${assessmentId}/scores`)
    .set('Host', schoolA.host)
    .set('Cookie', subjectTeacher.cookies)
    .expect(403);
  const intact = await agent()
    .get(`/api/v1/assessments/${assessmentId}/scores`)
    .set('Host', schoolA.host)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  assert.equal(intact.body.pupils[0].score, 28);
});

test('REP-01 snapshots freeze scores; form teacher and School B denied', async () => {
  const sessionA = await loginSession(app, schoolA.host, {
    email: 'admin.a.setup@example.test',
    password: passwordA,
  });
  const sessionB = await loginSession(app, schoolB.host, {
    email: 'admin.b.setup@example.test',
    password: passwordB,
  });
  const tenantA = await env.registry.getById(schoolA.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, (client) =>
    createSchoolAccount(client, {
      email: 'teacher.rep@example.test',
      password: 'Teacher-Pass-99!',
      displayName: 'Rep Teacher',
      roleId: 'teacher',
    }),
  );
  await env.connections.withTenantClient(tenantA, (client) =>
    createSchoolAccount(client, {
      email: 'teacher.form.rep@example.test',
      password: 'Teacher-Pass-99!',
      displayName: 'Rep Form',
      roleId: 'teacher',
    }),
  );
  const subjectTeacher = await loginSession(app, schoolA.host, {
    email: 'teacher.rep@example.test',
    password: 'Teacher-Pass-99!',
  });
  const formTeacher = await loginSession(app, schoolA.host, {
    email: 'teacher.form.rep@example.test',
    password: 'Teacher-Pass-99!',
  });

  const year = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/academic-years',
    { name: 'REP-AY-2026', startsOn: '2026-09-01', endsOn: '2027-07-31' },
    sessionA,
    201,
  );
  const yearId = year.body.academicYear.id as string;
  const term = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/academic-terms',
    {
      academicYearId: yearId,
      name: 'Term 1',
      startsOn: '2026-09-01',
      endsOn: '2026-12-15',
      sequenceNo: 1,
    },
    sessionA,
    201,
  );
  const termId = term.body.academicTerm.id as string;
  const grade = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/grade-levels',
    {
      code: 'REP1',
      displayName: 'Result Grade',
      educationStage: 'JSS',
      sequenceNo: 91,
    },
    sessionA,
    201,
  );
  const classA = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/classes',
    { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'REP 1A' },
    sessionA,
    201,
  );
  const subject = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/subjects',
    { code: `REP${Date.now().toString().slice(-4)}`, name: 'English' },
    sessionA,
    201,
  );
  const offering = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/class-subject-offerings',
    { classGroupId: classA.body.class.id, subjectId: subject.body.subject.id },
    sessionA,
    201,
  );
  const stu = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/students',
    {
      academicYearId: yearId,
      classGroupId: classA.body.class.id,
      givenName: 'Chika',
      familyName: 'Rep',
      dateOfBirth: '2015-04-12',
      guardian: {
        givenName: 'G',
        familyName: 'Rep',
        relationship: 'mother',
        email: `g.rep.${Date.now()}@example.test`,
      },
    },
    sessionA,
    201,
  );
  const studentId = stu.body.student.id as string;
  const staffList = await agent()
    .get('/api/v1/staff')
    .set('Host', schoolA.host)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  const teachAccount = (
    staffList.body.teacherAccounts as Array<{
      id: string;
      email: string;
      staffProfileId: string | null;
    }>
  ).find((a) => a.email === 'teacher.rep@example.test');
  const formAccount = (staffList.body.teacherAccounts as Array<{ id: string; email: string }>).find(
    (a) => a.email === 'teacher.form.rep@example.test',
  );
  assert.ok(teachAccount && formAccount);
  const teachStaff = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/staff',
    { givenName: 'Ada', familyName: 'Rep', accountId: teachAccount.id },
    sessionA,
    201,
  );
  const formStaff = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/staff',
    { givenName: 'Bola', familyName: 'FormRep', accountId: formAccount.id },
    sessionA,
    201,
  );
  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/teaching-assignments',
    {
      staffProfileId: teachStaff.body.staff.id,
      classSubjectOfferingId: offering.body.offering.id,
      startsOn: '2026-09-01',
    },
    sessionA,
    201,
  );
  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/form-teacher-assignments',
    {
      staffProfileId: formStaff.body.staff.id,
      classGroupId: classA.body.class.id,
      startsOn: '2026-09-01',
    },
    sessionA,
    201,
  );
  const assessment = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/assessments',
    {
      classSubjectOfferingId: offering.body.offering.id,
      academicTermId: termId,
      title: 'Mid-term',
      assessmentType: 'test',
      maxScore: 40,
      status: 'open',
    },
    subjectTeacher,
    201,
  );

  await agent()
    .post('/api/v1/results/drafts')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', sessionA.cookies)
    .send({
      classSubjectOfferingId: offering.body.offering.id,
      academicTermId: termId,
    })
    .expect(403);

  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/results/drafts',
    { classSubjectOfferingId: offering.body.offering.id, academicTermId: termId },
    formTeacher,
    403,
  );

  const incomplete = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/results/drafts',
    { classSubjectOfferingId: offering.body.offering.id, academicTermId: termId },
    sessionA,
    201,
  );
  const draftId = incomplete.body.snapshots[0].id as string;
  await postWithSession(
    app,
    schoolA.host,
    `/api/v1/results/${draftId}/finalize`,
    {},
    sessionA,
    403,
  );

  await putWithSession(
    app,
    schoolA.host,
    `/api/v1/assessments/${assessment.body.assessment.id}/scores`,
    { records: [{ studentId, score: 28 }] },
    subjectTeacher,
    200,
  );
  const complete = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/results/drafts',
    { classSubjectOfferingId: offering.body.offering.id, academicTermId: termId },
    sessionA,
    201,
  );
  assert.equal(complete.body.snapshots[0].completeness, 'complete');
  assert.equal(complete.body.snapshots[0].payload.assessments[0].score, 28);
  assert.equal(complete.body.snapshots[0].payload.termTotal, null);
  const snapshotId = complete.body.snapshots[0].id as string;

  await postWithSession(
    app,
    schoolA.host,
    `/api/v1/results/${snapshotId}/finalize`,
    {},
    subjectTeacher,
    403,
  );
  const finalized = await postWithSession(
    app,
    schoolA.host,
    `/api/v1/results/${snapshotId}/finalize`,
    {},
    sessionA,
    200,
  );
  assert.equal(finalized.body.snapshot.status, 'finalized');
  const published = await postWithSession(
    app,
    schoolA.host,
    `/api/v1/results/${snapshotId}/publish`,
    {},
    sessionA,
    200,
  );
  assert.equal(published.body.snapshot.status, 'published');

  await putWithSession(
    app,
    schoolA.host,
    `/api/v1/assessments/${assessment.body.assessment.id}/scores`,
    { records: [{ studentId, score: 31 }] },
    subjectTeacher,
    200,
  );
  const frozen = await agent()
    .get(`/api/v1/results/${snapshotId}`)
    .set('Host', schoolA.host)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  assert.equal(frozen.body.snapshot.payload.assessments[0].score, 28);

  const corrected = await postWithSession(
    app,
    schoolA.host,
    `/api/v1/results/${snapshotId}/supersede`,
    { reason: 'Corrected after remarking' },
    sessionA,
    200,
  );
  assert.equal(corrected.body.snapshot.payload.assessments[0].score, 31);
  const prior = await agent()
    .get(`/api/v1/results/${snapshotId}`)
    .set('Host', schoolA.host)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  assert.equal(prior.body.snapshot.status, 'superseded');
  assert.equal(prior.body.snapshot.payload.assessments[0].score, 28);

  await agent()
    .get(`/api/v1/results/${snapshotId}`)
    .set('Host', schoolA.host)
    .set('Cookie', formTeacher.cookies)
    .expect(403);
  await agent()
    .get(`/api/v1/results/${snapshotId}`)
    .set('Host', schoolB.host)
    .set('Cookie', sessionB.cookies)
    .expect(403);
});

test('FEE-01 invoices freeze prices; payments CSRF and School B denied', async () => {
  const sessionA = await loginSession(app, schoolA.host, {
    email: 'admin.a.setup@example.test',
    password: passwordA,
  });
  const sessionB = await loginSession(app, schoolB.host, {
    email: 'admin.b.setup@example.test',
    password: passwordB,
  });
  const tenantA = await env.registry.getById(schoolA.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, (client) =>
    createSchoolAccount(client, {
      email: 'teacher.fee@example.test',
      password: 'Teacher-Pass-99!',
      displayName: 'Fee Teacher',
      roleId: 'teacher',
    }),
  );
  const teacher = await loginSession(app, schoolA.host, {
    email: 'teacher.fee@example.test',
    password: 'Teacher-Pass-99!',
  });

  const year = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/academic-years',
    { name: 'FEE-AY-2028', startsOn: '2028-09-01', endsOn: '2029-07-31' },
    sessionA,
    201,
  );
  const yearId = year.body.academicYear.id as string;
  const term = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/academic-terms',
    {
      academicYearId: yearId,
      name: 'Term 1',
      startsOn: '2028-09-01',
      endsOn: '2028-12-15',
      sequenceNo: 1,
    },
    sessionA,
    201,
  );
  const grade = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/grade-levels',
    {
      code: `F${Date.now().toString().slice(-4)}`,
      displayName: 'Fee Grade',
      educationStage: 'JSS',
      sequenceNo: Number(String(Date.now()).slice(-6)),
    },
    sessionA,
    201,
  );
  const klass = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/classes',
    { academicYearId: yearId, gradeLevelId: grade.body.gradeLevel.id, name: 'FEE 1A' },
    sessionA,
    201,
  );
  const student = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/students',
    {
      academicYearId: yearId,
      classGroupId: klass.body.class.id,
      givenName: 'Bola',
      familyName: 'Fee',
      dateOfBirth: '2014-03-02',
      guardian: {
        givenName: 'G',
        familyName: 'Fee',
        relationship: 'mother',
        email: `g.fee.${Date.now()}@example.test`,
      },
    },
    sessionA,
    201,
  );

  const scheduleBody = {
    name: 'Term fees',
    academicYearId: yearId,
    academicTermId: term.body.academicTerm.id,
    classGroupId: klass.body.class.id,
    dueOn: '2028-10-31',
    items: [{ code: 'TUITION', description: 'Tuition', quantity: 1, unitPriceKobo: 1000000 }],
  };
  await request(app.getHttpServer())
    .post('/api/v1/fees/schedules')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', sessionA.cookies)
    .send(scheduleBody)
    .expect(403);
  await postWithSession(app, schoolA.host, '/api/v1/fees/schedules', scheduleBody, teacher, 403);
  const created = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/fees/schedules',
    scheduleBody,
    sessionA,
    201,
  );
  const scheduleId = created.body.schedule.id as string;
  await postWithSession(
    app,
    schoolA.host,
    `/api/v1/fees/schedules/${scheduleId}/activate`,
    {},
    sessionA,
    200,
  );
  const issued = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/fees/invoices',
    { feeScheduleId: scheduleId },
    sessionA,
    201,
  );
  assert.equal(issued.body.invoices.length, 1);
  assert.equal(issued.body.invoices[0].totalKobo, 1000000);
  const invoiceId = issued.body.invoices[0].id as string;

  const pay = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/payments',
    {
      studentId: student.body.student.id,
      amountKobo: 400000,
      method: 'cash',
      paidOn: '2026-10-26',
      idempotencyKey: 'http-pay-1',
      allocations: [{ invoiceId, amountKobo: 400000 }],
    },
    sessionA,
    201,
  );
  assert.equal(pay.body.payment.confirmation, 'staff_recorded');
  assert.ok(pay.body.payment.receipt.receiptNumber);

  const over = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/payments',
    {
      studentId: student.body.student.id,
      amountKobo: 700000,
      method: 'cash',
      paidOn: '2026-10-26',
      idempotencyKey: 'http-pay-over',
      allocations: [{ invoiceId, amountKobo: 700000 }],
    },
    sessionA,
    403,
  );
  assert.equal(over.body.code, 'PAYMENT_OVER_ALLOCATION');

  await agent()
    .get(`/api/v1/fees/invoices/${invoiceId}`)
    .set('Host', schoolB.host)
    .set('Cookie', sessionB.cookies)
    .expect(403);
});

test('HR-01/PAYR-01 staff and payroll approve/transfer; teacher and School B denied', async () => {
  const sessionA = await loginSession(app, schoolA.host, {
    email: 'admin.a.setup@example.test',
    password: passwordA,
  });
  const sessionB = await loginSession(app, schoolB.host, {
    email: 'admin.b.setup@example.test',
    password: passwordB,
  });
  const tenantA = await env.registry.getById(schoolA.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, (client) =>
    createSchoolAccount(client, {
      email: 'teacher.hr@example.test',
      password: 'Teacher-Pass-99!',
      displayName: 'HR Teacher',
      roleId: 'teacher',
    }),
  );
  const teacher = await loginSession(app, schoolA.host, {
    email: 'teacher.hr@example.test',
    password: 'Teacher-Pass-99!',
  });

  await request(app.getHttpServer())
    .post('/api/v1/staff')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', sessionA.cookies)
    .send({ givenName: 'Ada', familyName: 'Staff' })
    .expect(403);

  const created = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/staff',
    {
      givenName: 'Ada',
      familyName: 'Staff',
      jobTitle: 'Teacher',
      department: 'Science',
      startedOn: '2026-01-01',
    },
    sessionA,
    201,
  );
  const staffId = created.body.staff.id as string;
  await postWithSession(app, schoolA.host, '/api/v1/staff', created.body.staff, teacher, 403);

  const pay = await putWithSession(
    app,
    schoolA.host,
    `/api/v1/staff/${staffId}/pay-items`,
    {
      items: [
        { kind: 'earning', code: 'BASIC', description: 'Basic pay', amountKobo: 20000000 },
        { kind: 'deduction', code: 'RENT', description: 'Rent', amountKobo: 2000000 },
      ],
    },
    sessionA,
    200,
  );
  assert.equal(pay.body.payItems.length, 2);
  await putWithSession(
    app,
    schoolA.host,
    `/api/v1/staff/${staffId}/pay-items`,
    { items: [{ kind: 'earning', code: 'BASIC', description: 'Basic', amountKobo: 1 }] },
    teacher,
    403,
  );

  const period = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/payroll/periods',
    { name: 'HR Oct 2026', startsOn: '2026-10-01', endsOn: '2026-10-31' },
    sessionA,
    201,
  );
  const run = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/payroll/runs',
    { payPeriodId: period.body.period.id },
    sessionA,
    201,
  );
  const runId = run.body.run.id as string;
  const calculated = await postWithSession(
    app,
    schoolA.host,
    `/api/v1/payroll/runs/${runId}/calculate`,
    {},
    sessionA,
    201,
  );
  assert.equal(calculated.body.run.status, 'draft');
  assert.ok(calculated.body.run.lines.some((l: { code: string }) => l.code === 'PAYE'));
  assert.ok(calculated.body.run.netKobo < 18000000);

  const submitted = await postWithSession(
    app,
    schoolA.host,
    `/api/v1/payroll/runs/${runId}/finalize`,
    {},
    sessionA,
    201,
  );
  assert.equal(submitted.body.run.status, 'pending_approval');
  const selfApprove = await postWithSession(
    app,
    schoolA.host,
    `/api/v1/payroll/runs/${runId}/finalize`,
    {},
    sessionA,
    403,
  );
  assert.equal(selfApprove.body.code, 'PAYROLL_CHECKER_REQUIRED');
  const payAttempt = await postWithSession(
    app,
    schoolA.host,
    `/api/v1/payroll/runs/${runId}/pay`,
    { transferReference: 'BANK-REF-001' },
    sessionA,
    403,
  );
  assert.equal(payAttempt.body.code, 'PAYROLL_NOT_APPROVED');

  await agent()
    .get(`/api/v1/payroll/runs/${runId}`)
    .set('Host', schoolA.host)
    .set('Cookie', teacher.cookies)
    .expect(403);
  await agent()
    .get(`/api/v1/payroll/runs/${runId}`)
    .set('Host', schoolB.host)
    .set('Cookie', sessionB.cookies)
    .expect(403);
  await agent()
    .get(`/api/v1/staff/${staffId}`)
    .set('Host', schoolB.host)
    .set('Cookie', sessionB.cookies)
    .expect(403);
});

test('COM-01/POR-01 announcements and portals; audience, CSRF and School B denied', async () => {
  const sessionA = await loginSession(app, schoolA.host, {
    email: 'admin.a.setup@example.test',
    password: passwordA,
  });
  const sessionB = await loginSession(app, schoolB.host, {
    email: 'admin.b.setup@example.test',
    password: passwordB,
  });
  const stamp = Date.now();
  const tenantA = await env.registry.getById(schoolA.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, (client) =>
    createSchoolAccount(client, {
      email: `teacher.por.${stamp}@example.test`,
      password: 'Teacher-Pass-99!',
      displayName: 'Portal Teacher',
      roleId: 'teacher',
    }),
  );
  const teacher = await loginSession(app, schoolA.host, {
    email: `teacher.por.${stamp}@example.test`,
    password: 'Teacher-Pass-99!',
  });

  const year = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/academic-years',
    { name: `POR-AY-${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
    sessionA,
    201,
  );
  const yearId = year.body.academicYear.id as string;
  const grade = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/grade-levels',
    {
      code: `P${String(stamp).slice(-4)}`,
      displayName: 'Portal Grade',
      educationStage: 'JSS',
      sequenceNo: Number(String(stamp).slice(-5)),
    },
    sessionA,
    201,
  );
  const klass = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/classes',
    {
      academicYearId: yearId,
      gradeLevelId: grade.body.gradeLevel.id,
      name: `POR ${stamp}`,
    },
    sessionA,
    201,
  );
  const classId = klass.body.class.id as string;
  const yearB = await postWithSession(
    app,
    schoolB.host,
    '/api/v1/school/academic-years',
    { name: `POR-B-${stamp}`, startsOn: '2026-09-01', endsOn: '2027-07-31' },
    sessionB,
    201,
  );
  const gradeB = await postWithSession(
    app,
    schoolB.host,
    '/api/v1/school/grade-levels',
    {
      code: `B${String(stamp).slice(-4)}`,
      displayName: 'Portal B',
      educationStage: 'JSS',
      sequenceNo: Number(String(stamp).slice(-5)),
    },
    sessionB,
    201,
  );
  const classB = await postWithSession(
    app,
    schoolB.host,
    '/api/v1/school/classes',
    {
      academicYearId: yearB.body.academicYear.id,
      gradeLevelId: gradeB.body.gradeLevel.id,
      name: `PORB ${stamp}`,
    },
    sessionB,
    201,
  );

  const linked = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/students',
    {
      academicYearId: yearId,
      classGroupId: classId,
      givenName: 'Ada',
      familyName: `Por${stamp}`,
      dateOfBirth: '2014-01-02',
      guardian: {
        givenName: 'Ifeoma',
        familyName: `Por${stamp}`,
        relationship: 'mother',
        email: `ifeoma.por.${stamp}@example.test`,
      },
    },
    sessionA,
    201,
  );
  const linkedId = linked.body.student.id as string;
  const other = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/students',
    {
      academicYearId: yearId,
      classGroupId: classId,
      givenName: 'Bola',
      familyName: `Oth${stamp}`,
      dateOfBirth: '2014-06-06',
      guardian: {
        givenName: 'Chidi',
        familyName: `Oth${stamp}`,
        relationship: 'father',
        email: `chidi.por.${stamp}@example.test`,
      },
    },
    sessionA,
    201,
  );
  const otherId = other.body.student.id as string;
  const detail = await agent()
    .get(`/api/v1/students/${linkedId}`)
    .set('Host', schoolA.host)
    .set('Cookie', sessionA.cookies)
    .expect(200);
  const guardianId = (detail.body.guardians[0].guardianId ??
    detail.body.guardians[0].guardian.id) as string;

  const draft = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/announcements',
    { title: 'Hidden draft', body: 'Recipients must not see this.', audienceType: 'school' },
    sessionA,
    201,
  );
  const published = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/announcements',
    { title: 'Guardian notice', body: 'Guardians only after publish.', audienceType: 'guardians' },
    sessionA,
    201,
  );
  const staffNotice = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/announcements',
    { title: 'Staff notice', body: 'Staff only after publish.', audienceType: 'staff' },
    sessionA,
    201,
  );
  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/announcements',
    {
      title: 'Foreign class',
      body: 'Must fail.',
      audienceType: 'class',
      classGroupId: classB.body.class.id,
    },
    sessionA,
    403,
  );
  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/announcements',
    { title: 'Teacher draft', body: 'Must fail.', audienceType: 'school' },
    teacher,
    403,
  );
  const statusPatch = await patchWithSession(
    app,
    schoolA.host,
    `/api/v1/announcements/${published.body.announcement.id}`,
    { status: 'published' },
    sessionA,
    403,
  );
  assert.equal(statusPatch.body.code, 'VALIDATION_ERROR');
  await request(app.getHttpServer())
    .post(`/api/v1/announcements/${published.body.announcement.id}/publish`)
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', sessionA.cookies)
    .expect(403);
  await postWithSession(
    app,
    schoolA.host,
    `/api/v1/announcements/${published.body.announcement.id}/publish`,
    {},
    sessionA,
    201,
  );
  await postWithSession(
    app,
    schoolA.host,
    `/api/v1/announcements/${staffNotice.body.announcement.id}/publish`,
    {},
    sessionA,
    201,
  );
  await postWithSession(
    app,
    schoolA.host,
    `/api/v1/announcements/${published.body.announcement.id}/publish`,
    {},
    teacher,
    403,
  );

  const guardianEmail = `gua.por.${stamp}@example.test`;
  const studentEmail = `stu.por.${stamp}@example.test`;
  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/portal/access/guardian',
    {
      guardianId,
      email: guardianEmail,
      password: 'Portal-Pass-99',
      displayName: 'Guardian Portal',
    },
    sessionA,
    201,
  );
  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/portal/access/student',
    {
      studentId: linkedId,
      email: studentEmail,
      password: 'Portal-Pass-99',
      displayName: 'Student Portal',
    },
    sessionA,
    201,
  );

  const guardian = await loginSession(app, schoolA.host, {
    email: guardianEmail,
    password: 'Portal-Pass-99',
  });
  const student = await loginSession(app, schoolA.host, {
    email: studentEmail,
    password: 'Portal-Pass-99',
  });

  const visible = await agent()
    .get('/api/v1/announcements')
    .set('Host', schoolA.host)
    .set('Cookie', guardian.cookies)
    .expect(200);
  const titles = (visible.body.announcements as Array<{ id: string; title: string }>).map(
    (row) => row.id,
  );
  assert.equal(titles.includes(published.body.announcement.id as string), true);
  assert.equal(titles.includes(draft.body.announcement.id as string), false);
  assert.equal(titles.includes(staffNotice.body.announcement.id as string), false);
  await agent()
    .get(`/api/v1/announcements/${draft.body.announcement.id}`)
    .set('Host', schoolA.host)
    .set('Cookie', guardian.cookies)
    .expect(403);

  const children = await agent()
    .get('/api/v1/portal/children')
    .set('Host', schoolA.host)
    .set('Cookie', guardian.cookies)
    .expect(200);
  assert.equal(children.body.children.length, 1);
  assert.equal(children.body.children[0].id, linkedId);
  await agent()
    .get(`/api/v1/portal/children/${otherId}`)
    .set('Host', schoolA.host)
    .set('Cookie', guardian.cookies)
    .expect(403);
  await agent()
    .get(`/api/v1/portal/children/${otherId}`)
    .set('Host', schoolA.host)
    .set('Cookie', student.cookies)
    .expect(403);
  await agent()
    .get(`/api/v1/portal/children/${linkedId}`)
    .set('Host', schoolA.host)
    .set('Cookie', student.cookies)
    .expect(200);
  await agent()
    .get(`/api/v1/portal/children/${otherId}/tools`)
    .set('Host', schoolA.host)
    .set('Cookie', guardian.cookies)
    .expect(403);
  await agent()
    .get(`/api/v1/portal/family-home`)
    .set('Host', schoolA.host)
    .set('Cookie', guardian.cookies)
    .expect(200);
  await agent()
    .get(`/api/v1/portal/children/${linkedId}/tools`)
    .set('Host', schoolA.host)
    .set('Cookie', guardian.cookies)
    .expect(200);
  await agent()
    .get(`/api/v1/portal/children/${linkedId}`)
    .set('Host', schoolB.host)
    .set('Cookie', sessionB.cookies)
    .expect(403);
  await agent()
    .get(`/api/v1/announcements/${published.body.announcement.id}`)
    .set('Host', schoolB.host)
    .set('Cookie', sessionB.cookies)
    .expect(403);

  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/portal/access/guardian',
    {
      guardianId,
      email: `hijack.${stamp}@example.test`,
      password: 'Portal-Pass-99',
      displayName: 'Hijack',
    },
    guardian,
    403,
  );
  await postWithSession(
    app,
    schoolA.host,
    `/api/v1/announcements/${draft.body.announcement.id}/archive`,
    {},
    guardian,
    403,
  );

  const staffHome = await agent()
    .get('/api/v1/portal/staff')
    .set('Host', schoolA.host)
    .set('Cookie', teacher.cookies)
    .expect(200);
  assert.equal(staffHome.body.staff, null);
  await agent()
    .get('/api/v1/payroll/runs')
    .set('Host', schoolA.host)
    .set('Cookie', teacher.cookies)
    .expect(403);
  await agent()
    .get('/api/v1/portal/staff')
    .set('Host', schoolA.host)
    .set('Cookie', guardian.cookies)
    .expect(403);

  await agent().get('/register').set('Host', schoolA.host).expect(404);
  await agent().get('/api/v1/auth/register').set('Host', schoolA.host).expect(404);
  await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/auth/register',
    { email: `public.${stamp}@example.test`, password: 'Portal-Pass-99', displayName: 'Public' },
    404,
  );
});

test('DOC-01/IMP-01 documents and student CSV imports; CSRF and School B denied', async () => {
  const stamp = Date.now();
  const admin = await loginSession(app, schoolA.host, {
    email: 'admin.a.setup@example.test',
    password: passwordA,
  });
  const adminB = await loginSession(app, schoolB.host, {
    email: 'admin.b.setup@example.test',
    password: passwordB,
  });
  const agent = () => request(app.getHttpServer());

  const year = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/academic-years',
    {
      name: `Imp Year ${stamp}`,
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
    },
    admin,
    201,
  );
  const grade = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/grade-levels',
    {
      code: `IG${String(stamp).slice(-4)}`,
      displayName: 'Import Grade',
      educationStage: 'PRIMARY',
      sequenceNo: Number(String(stamp).slice(-3)) || 1,
    },
    admin,
    201,
  );
  const klass = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/classes',
    {
      academicYearId: year.body.academicYear.id,
      gradeLevelId: grade.body.gradeLevel.id,
      name: 'Import Class A',
    },
    admin,
    201,
  );
  assert.ok(klass.body.class.id);

  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
  const uploadDoc = await agent()
    .post('/api/v1/documents')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', admin.cookies)
    .set('x-csrf-token', admin.csrfToken)
    .field('title', 'Handbook')
    .field('category', 'general')
    .field('ownerType', 'school')
    .attach('file', pdf, { filename: 'handbook.pdf', contentType: 'application/pdf' })
    .expect(201);
  assert.equal(uploadDoc.body.document.downloadable, true);
  const docId = uploadDoc.body.document.id as string;

  const dl = await agent()
    .get(`/api/v1/documents/${docId}/download`)
    .set('Host', schoolA.host)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.equal(dl.headers['x-content-type-options'], 'nosniff');
  assert.match(String(dl.headers['content-disposition']), /attachment/);

  await agent()
    .get(`/api/v1/documents/${docId}/download`)
    .set('Host', schoolB.host)
    .set('Cookie', adminB.cookies)
    .expect(403);

  await agent()
    .post('/api/v1/documents')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', admin.cookies)
    .attach('file', pdf, { filename: 'nocsrf.pdf', contentType: 'application/pdf' })
    .expect(403);

  const csv = Buffer.from(
    [
      'given_name,family_name,date_of_birth,academic_year_name,class_name,guardian_given_name,guardian_family_name,guardian_relationship',
      `Chidi,Eze,2014-05-01,Imp Year ${stamp},Import Class A,Uche,Eze,father`,
      `Bad,Row,xx,Imp Year ${stamp},Import Class A,Uche,Eze,father`,
    ].join('\n'),
  );
  const imp = await agent()
    .post('/api/v1/imports')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', admin.cookies)
    .set('x-csrf-token', admin.csrfToken)
    .field('entityType', 'students')
    .attach('file', csv, { filename: 'students.csv', contentType: 'text/csv' })
    .expect(201);
  assert.equal(imp.body.job.validCount, 1);
  assert.equal(imp.body.job.invalidCount, 1);
  const jobId = imp.body.job.id as string;

  await agent()
    .get(`/api/v1/imports/${jobId}`)
    .set('Host', schoolB.host)
    .set('Cookie', adminB.cookies)
    .expect(403);

  const committed = await postWithSession(
    app,
    schoolA.host,
    `/api/v1/imports/${jobId}/commit`,
    { idempotencyKey: `http-imp-${stamp}` },
    admin,
    200,
  );
  assert.equal(committed.body.job.status, 'committed');
  assert.equal(committed.body.job.createdCount, 1);

  const again = await postWithSession(
    app,
    schoolA.host,
    `/api/v1/imports/${jobId}/commit`,
    { idempotencyKey: `http-imp-${stamp}-repeat` },
    admin,
    200,
  );
  assert.equal(again.body.job.createdCount, 1);

  const errCsv = await agent()
    .get(`/api/v1/imports/${jobId}/errors.csv`)
    .set('Host', schoolA.host)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.match(String(errCsv.text), /row_number/);
  assert.equal(errCsv.headers['cache-control'], 'private, no-store');
  assert.equal(errCsv.headers['x-content-type-options'], 'nosniff');

  assert.equal(dl.headers['cache-control'], 'private, no-store');
  assert.match(String(dl.headers['content-disposition']), /filename\*=/);

  await agent()
    .get(`/api/v1/documents/${docId}/download`)
    .set('Host', schoolA.host)
    .set('Cookie', admin.cookies)
    .set('Range', 'bytes=0-10')
    .expect(403);

  await agent().get(`/api/v1/documents/${docId}/download`).set('Host', schoolA.host).expect(401);

  await agent()
    .post(`/api/v1/documents/${docId}/archive`)
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', admin.cookies)
    .expect(403);

  await postWithSession(
    app,
    schoolA.host,
    `/api/v1/imports/${jobId}/commit`,
    { idempotencyKey: `http-imp-b-${stamp}` },
    adminB,
    401,
  );
});

test('DOC transfer security: logout and password-reset revoke download; login rotates cookie', async () => {
  const stamp = Date.now();
  const session = await loginSession(app, schoolA.host, {
    email: 'admin.a.setup@example.test',
    password: passwordA,
  });
  const pdf = Buffer.from(`%PDF-1.4\n${stamp}\ntrailer<<>>\n%%EOF\n`);
  const uploadDoc = await agent()
    .post('/api/v1/documents')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .set('x-csrf-token', session.csrfToken)
    .field('title', 'Revoke Probe')
    .field('category', 'general')
    .field('ownerType', 'school')
    .attach('file', pdf, { filename: 'revoke.pdf', contentType: 'application/pdf' })
    .expect(201);
  const docId = uploadDoc.body.document.id as string;

  await agent()
    .get(`/api/v1/documents/${docId}/download`)
    .set('Host', schoolA.host)
    .set('Cookie', session.cookies)
    .expect(200);

  await agent()
    .post('/api/v1/auth/logout')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .set('x-csrf-token', session.csrfToken)
    .expect(204);

  await agent()
    .get(`/api/v1/documents/${docId}/download`)
    .set('Host', schoolA.host)
    .set('Cookie', session.cookies)
    .expect(401);

  const beforeReset = await loginSession(app, schoolA.host, {
    email: 'admin.a.setup@example.test',
    password: passwordA,
  });
  const beforeCookie = beforeReset.cookies.match(/school_session=([^;]+)/)?.[1];
  assert.ok(beforeCookie);

  const reqReset = await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/auth/password-reset/request',
    { email: 'admin.a.setup@example.test' },
    204,
  );
  const resetToken = reqReset.headers['x-test-reset-token'];
  assert.ok(typeof resetToken === 'string' && resetToken.length > 10);
  const newPassword = `Reset-A-${stamp}!`;
  await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/auth/password-reset/confirm',
    { token: resetToken, newPassword },
    204,
  );

  await agent()
    .get(`/api/v1/documents/${docId}/download`)
    .set('Host', schoolA.host)
    .set('Cookie', beforeReset.cookies)
    .expect(401);

  const afterReset = await loginSession(app, schoolA.host, {
    email: 'admin.a.setup@example.test',
    password: newPassword,
  });
  const afterCookie = afterReset.cookies.match(/school_session=([^;]+)/)?.[1];
  assert.ok(afterCookie);
  assert.notEqual(afterCookie, beforeCookie);

  await agent()
    .get(`/api/v1/documents/${docId}/download`)
    .set('Host', schoolA.host)
    .set('Cookie', afterReset.cookies)
    .expect(200);

  // Restore passwordA for later suite cases that reuse the shared admin.
  const restoreReq = await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/auth/password-reset/request',
    { email: 'admin.a.setup@example.test' },
    204,
  );
  const restoreToken = restoreReq.headers['x-test-reset-token'];
  assert.ok(typeof restoreToken === 'string');
  await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/auth/password-reset/confirm',
    { token: restoreToken, newPassword: passwordA },
    204,
  );
});

test('RPT-01 reports catalogue, CSV export headers, teacher fee denial, School B isolation', async () => {
  const stamp = Date.now();
  const admin = await loginSession(app, schoolA.host, {
    email: 'admin.a.setup@example.test',
    password: passwordA,
  });
  const tenantA = await env.registry.getById(schoolA.id);
  assert.ok(tenantA);
  await env.connections.withTenantClient(tenantA, (client) =>
    createSchoolAccount(client, {
      email: `teacher.rpt.${stamp}@example.test`,
      password: 'Teacher-Rpt-99!',
      displayName: 'RPT Teacher',
      roleId: 'teacher',
    }),
  );
  const teacher = await loginSession(app, schoolA.host, {
    email: `teacher.rpt.${stamp}@example.test`,
    password: 'Teacher-Rpt-99!',
  });

  const catalog = await agent()
    .get('/api/v1/reports')
    .set('Host', schoolA.host)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.ok(Array.isArray(catalog.body.reports));
  assert.ok(catalog.body.reports.some((r: { kind: string }) => r.kind === 'enrolment'));
  assert.ok(catalog.body.reports.some((r: { kind: string }) => r.kind === 'fees'));

  const teacherCatalog = await agent()
    .get('/api/v1/reports')
    .set('Host', schoolA.host)
    .set('Cookie', teacher.cookies)
    .expect(200);
  assert.equal(
    teacherCatalog.body.reports.some((r: { kind: string }) => r.kind === 'fees'),
    false,
  );

  const year = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/academic-years',
    {
      name: `RPT HTTP ${stamp}`,
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
    },
    admin,
    201,
  );
  const grade = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/grade-levels',
    {
      code: `RH${stamp % 10000}`,
      displayName: 'RPT Grade',
      educationStage: 'PRIMARY',
      sequenceNo: 80 + (Number(stamp) % 40),
    },
    admin,
    201,
  );
  const klass = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/school/classes',
    {
      academicYearId: year.body.academicYear.id,
      gradeLevelId: grade.body.gradeLevel.id,
      name: 'RPT Class',
    },
    admin,
    201,
  );
  await postWithSession(
    app,
    schoolA.host,
    '/api/v1/students',
    {
      givenName: '=Cmd',
      familyName: 'Export',
      dateOfBirth: '2014-05-01',
      academicYearId: year.body.academicYear.id,
      classGroupId: klass.body.class.id,
      guardian: {
        givenName: 'Guard',
        familyName: 'Export',
        relationship: 'mother',
        email: `guard.rpt.${stamp}@example.test`,
      },
    },
    admin,
    201,
  );

  const enrol = await agent()
    .get(`/api/v1/reports/enrolment?academicYearId=${year.body.academicYear.id}`)
    .set('Host', schoolA.host)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.ok(enrol.body.report.total >= 1);

  const csv = await agent()
    .get(`/api/v1/reports/enrolment.csv?academicYearId=${year.body.academicYear.id}`)
    .set('Host', schoolA.host)
    .set('Cookie', admin.cookies)
    .expect(200);
  assert.match(String(csv.headers['content-type']), /text\/csv/);
  assert.equal(csv.headers['x-content-type-options'], 'nosniff');
  assert.match(String(csv.headers['cache-control']), /private/);
  assert.match(String(csv.headers['content-disposition']), /attachment/);
  assert.match(String(csv.text), /'=Cmd/);

  await agent()
    .get('/api/v1/reports/enrolment.csv')
    .set('Host', schoolA.host)
    .set('Cookie', admin.cookies)
    .set('Range', 'bytes=0-10')
    .expect(403);

  await agent()
    .get('/api/v1/reports/fees')
    .set('Host', schoolA.host)
    .set('Cookie', teacher.cookies)
    .expect(403);

  const b = await loginSession(app, schoolB.host, {
    email: 'admin.b.setup@example.test',
    password: passwordB,
  });
  const cross = await agent()
    .get(`/api/v1/reports/enrolment?academicYearId=${year.body.academicYear.id}`)
    .set('Host', schoolB.host)
    .set('Cookie', b.cookies)
    .expect(200);
  assert.equal(
    (cross.body.report.rows as Array<{ givenName: string }>).some((r) => r.givenName === '=Cmd'),
    false,
  );
});

test('IAM-01 MFA: password alone is not a full session; TOTP and replay rules', async () => {
  const { generateTotpCodeForTests, activateMfaForTests, createSchoolAccount } =
    await import('@myskolos/db');
  const stamp = Date.now();
  const mfaEmail = `mfa.probe.${stamp}@example.test`;
  const mfaPassword = 'Mfa-Probe-Pass-99!';
  const encryptionKey =
    process.env.APP_ENCRYPTION_KEY ?? 'local_only_replace_with_32_byte_base64_key';
  const tenantA = await env.registry.getById(schoolA.id);
  assert.ok(tenantA);
  const account = await env.connections.withTenantClient(tenantA, (client) =>
    createSchoolAccount(client, {
      email: mfaEmail,
      password: mfaPassword,
      displayName: 'MFA Probe',
      roleId: 'school_admin',
    }),
  );
  const activated = await env.connections.withTenantClient(tenantA, (client) =>
    activateMfaForTests(client, {
      accountId: account.id,
      encryptionKey,
      emailLabel: mfaEmail,
    }),
  );

  const login = await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/auth/session',
    { email: mfaEmail, password: mfaPassword },
    200,
  );
  assert.equal(login.body.status, 'mfa_required');
  const challengeJar = cookieHeader(login.headers['set-cookie']);
  assert.match(challengeJar, /ms_mfa_challenge=/);

  await request(app.getHttpServer())
    .get('/api/v1/school/profile')
    .set('Host', schoolA.host)
    .set('Cookie', challengeJar)
    .expect(401);

  const code = generateTotpCodeForTests(activated.secretBase32);
  const csrfMfa = await issueCsrf(app, schoolA.host, challengeJar);
  const ok = await request(app.getHttpServer())
    .post('/api/v1/auth/mfa/challenge')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', mergeCookies(challengeJar, csrfMfa.cookie))
    .set('x-csrf-token', csrfMfa.token)
    .send({ code })
    .expect(200);
  assert.equal(ok.body.status, 'authenticated');

  // Consumed challenge token cannot be replayed with the same TOTP.
  const csrfReplay = await issueCsrf(app, schoolA.host, challengeJar);
  await request(app.getHttpServer())
    .post('/api/v1/auth/mfa/challenge')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', mergeCookies(challengeJar, csrfReplay.cookie))
    .set('x-csrf-token', csrfReplay.token)
    .send({ code })
    .expect(401);

  // Cross-school challenge reuse denied (School B challenge cookie on School A host).
  const tenantB = await env.registry.getById(schoolB.id);
  assert.ok(tenantB);
  const accountB = await env.connections.withTenantClient(tenantB, (client) =>
    createSchoolAccount(client, {
      email: `mfa.cross.${stamp}@example.test`,
      password: mfaPassword,
      displayName: 'MFA Cross B',
      roleId: 'school_admin',
    }),
  );
  const activatedB = await env.connections.withTenantClient(tenantB, (client) =>
    activateMfaForTests(client, {
      accountId: accountB.id,
      encryptionKey,
      emailLabel: `mfa.cross.${stamp}@example.test`,
    }),
  );
  const loginB = await postUnsafe(
    app,
    schoolB.host,
    '/api/v1/auth/session',
    { email: `mfa.cross.${stamp}@example.test`, password: mfaPassword },
    200,
  );
  assert.equal(loginB.body.status, 'mfa_required');
  const jarB = cookieHeader(loginB.headers['set-cookie']);
  const csrfCross = await issueCsrf(app, schoolA.host, jarB);
  await request(app.getHttpServer())
    .post('/api/v1/auth/mfa/challenge')
    .set('Host', schoolA.host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', mergeCookies(jarB, csrfCross.cookie))
    .set('x-csrf-token', csrfCross.token)
    .send({ code: generateTotpCodeForTests(activatedB.secretBase32) })
    .expect(401);
});

test('CR-12 deferred P1 and gated routes fail closed (404 / policy deny)', async () => {
  const admin = await loginSession(app, schoolA.host, {
    email: 'admin.a.setup@example.test',
    password: passwordA,
  });
  const agent = () => request(app.getHttpServer());

  const deferredGets = [
    '/api/v1/ai/insights',
    '/api/v1/ai/marking',
    '/api/v1/result-pins',
    '/api/v1/debtor-risk/summary',
    '/api/v1/export-jobs',
    '/api/v1/billing/paystack/setup',
    '/api/v1/gps/live',
    '/api/v1/websites/publish',
    '/register',
    '/api/v1/auth/register',
    '/api/v1/hr/admin',
  ];
  for (const path of deferredGets) {
    await agent().get(path).set('Host', schoolA.host).set('Cookie', admin.cookies).expect(404);
  }

  const implementedGets = [
    '/api/v1/transport/routes',
    '/api/v1/store/items',
    '/api/v1/hostels',
    '/api/v1/portal/library/catalog',
    '/api/v1/push/devices',
    '/api/v1/timetable/substitutions',
    '/api/v1/accounting/chart',
    '/api/v1/accounting/periods',
    '/api/v1/accounting/trial-balance?fromOn=2026-01-01&toOn=2026-12-31',
    '/api/v1/account/deletion-requests',
    '/api/v1/cbt/exams',
    '/api/v1/behaviour/incidents',
    '/api/v1/websites',
  ];
  for (const path of implementedGets) {
    const res = await agent().get(path).set('Host', schoolA.host).set('Cookie', admin.cookies);
    assert.notEqual(res.status, 404, `${path} must not stay on the CR-12 404 list`);
  }

  await postUnsafe(
    app,
    schoolA.host,
    '/api/v1/auth/register',
    {
      email: `public.cr12.${Date.now()}@example.test`,
      password: 'Portal-Pass-99',
      displayName: 'Public',
    },
    404,
  );

  const period = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/payroll/periods',
    {
      name: `CR12 ${Date.now()}`,
      startsOn: '2026-11-01',
      endsOn: '2026-11-30',
    },
    admin,
    201,
  );
  const run = await postWithSession(
    app,
    schoolA.host,
    '/api/v1/payroll/runs',
    { payPeriodId: period.body.period.id },
    admin,
    201,
  );
  const finalize = await postWithSession(
    app,
    schoolA.host,
    `/api/v1/payroll/runs/${run.body.run.id}/finalize`,
    {},
    admin,
    403,
  );
  assert.equal(finalize.body.code, 'PAYROLL_NOT_CALCULATED');
});
