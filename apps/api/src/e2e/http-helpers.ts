import assert from 'node:assert/strict';
import request, { type Response } from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { generateTotpCodeForTests, generatePlatformTotpCodeForTests } from '@myskolos/db';

export const TEST_ORIGIN = 'http://localhost:3000';

export const PROVISIONING_KEY_HEADER = 'x-myskolos-provisioning-key';

/** E2E provisioning key — must match `TENANT_PROVISIONING_SECRET` set before `createHttpApp()`. */
export const E2E_TENANT_PROVISIONING_SECRET =
  'e2e_tenant_provisioning_secret_min_32_chars';

export function provisioningKeyHeaders(): Record<string, string> {
  const secret =
    process.env.TENANT_PROVISIONING_SECRET?.trim() || E2E_TENANT_PROVISIONING_SECRET;
  return { [PROVISIONING_KEY_HEADER]: secret };
}

/** Mimics a real browser so credential POST guards allow supertest traffic. */
export const E2E_BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

/** Host|email → TOTP secret for synthetic HTTP E2E accounts. */
const totpSecrets = new Map<string, string>();

export function registerTotpSecret(host: string, email: string, secret: string): void {
  totpSecrets.set(`${host}|${email.trim().toLowerCase()}`, secret);
}

export function lookupTotpSecret(host: string, email: string): string | undefined {
  return totpSecrets.get(`${host}|${email.trim().toLowerCase()}`);
}

/** Extract `name=value` pairs from Set-Cookie header(s), last write wins per name. */
export function cookieHeader(setCookie: string | string[] | undefined): string {
  assert.ok(setCookie, 'expected Set-Cookie');
  const list = Array.isArray(setCookie) ? setCookie : [setCookie];
  const map = new Map<string, string>();
  for (const raw of list) {
    const pair = raw.split(';')[0]?.trim();
    if (!pair) continue;
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const name = pair.slice(0, eq);
    const value = pair.slice(eq + 1);
    // Empty value clears (Express clearCookie).
    if (value === '') map.delete(name);
    else map.set(name, pair);
  }
  const joined = [...map.values()].join('; ');
  assert.ok(joined.length > 0, 'expected non-empty cookies after Set-Cookie parse');
  return joined;
}

export function mergeCookies(...parts: Array<string | string[] | undefined>): string {
  const map = new Map<string, string>();
  const ingest = (raw: string) => {
    // Set-Cookie line → first segment; Cookie header → semicolon-separated pairs.
    const segments =
      raw.includes('Path=') || raw.includes('HttpOnly')
        ? [raw.split(';')[0]!.trim()]
        : raw.split(';').map((s) => s.trim());
    for (const pair of segments) {
      if (!pair.includes('=')) continue;
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (!name) continue;
      if (value === '') map.delete(name);
      else map.set(name, `${name}=${value}`);
    }
  };
  for (const p of parts) {
    if (!p) continue;
    if (Array.isArray(p)) for (const item of p) ingest(item);
    else ingest(p);
  }
  return [...map.values()].join('; ');
}

export async function issueCsrf(
  app: INestApplication,
  host: string,
  existingCookies?: string,
): Promise<{ token: string; cookie: string }> {
  const req = request(app.getHttpServer()).get('/api/v1/auth/csrf').set('Host', host);
  if (existingCookies) req.set('Cookie', existingCookies);
  const res = await req.expect(200);
  assert.ok(typeof res.body.csrfToken === 'string' && res.body.csrfToken.length > 8);
  return { token: res.body.csrfToken as string, cookie: cookieHeader(res.headers['set-cookie']) };
}

export async function postUnsafe(
  app: INestApplication,
  host: string,
  path: string,
  body: unknown,
  expectedStatus: number,
  extra: Record<string, string> = {},
): Promise<Response> {
  const csrf = await issueCsrf(app, host);
  const req = request(app.getHttpServer())
    .post(path)
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('User-Agent', E2E_BROWSER_USER_AGENT)
    .set('Cookie', csrf.cookie)
    .set('x-csrf-token', csrf.token);
  for (const [k, v] of Object.entries(extra)) req.set(k, v);
  return req.send(body as object).expect(expectedStatus);
}

export async function patchWithSession(
  app: INestApplication,
  host: string,
  path: string,
  body: unknown,
  session: { cookies: string; csrfToken: string },
  expectedStatus: number,
): Promise<Response> {
  return request(app.getHttpServer())
    .patch(path)
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .set('x-csrf-token', session.csrfToken)
    .send(body as object)
    .expect(expectedStatus);
}

/**
 * Tests that assert an inbox title or a push outbox row need the notice to be
 * visible immediately. The school default (21:00–06:00 Africa/Lagos) defers
 * those on purpose. Turning the school policy off is the admin action those
 * tests are checking; the quiet-hours suite still covers deferral.
 */
export async function disableSchoolQuietHours(
  app: INestApplication,
  host: string,
  session: { cookies: string; csrfToken: string },
): Promise<void> {
  await patchWithSession(
    app,
    host,
    '/api/v1/school/control-centre/quiet-hours',
    { enabled: false },
    session,
    200,
  );
}

export async function putWithSession(
  app: INestApplication,
  host: string,
  path: string,
  body: unknown,
  session: { cookies: string; csrfToken: string },
  expectedStatus: number,
): Promise<Response> {
  return request(app.getHttpServer())
    .put(path)
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .set('x-csrf-token', session.csrfToken)
    .send(body as object)
    .expect(expectedStatus);
}

export async function postWithSession(
  app: INestApplication,
  host: string,
  path: string,
  body: unknown,
  session: { cookies: string; csrfToken: string },
  expectedStatus: number,
): Promise<Response> {
  return request(app.getHttpServer())
    .post(path)
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', session.cookies)
    .set('x-csrf-token', session.csrfToken)
    .send(body as object)
    .expect(expectedStatus);
}

async function completeMfaChallenge(
  app: INestApplication,
  host: string,
  jar: string,
  totpSecret: string,
): Promise<{ body: Record<string, unknown>; jar: string }> {
  const code = generateTotpCodeForTests(totpSecret);
  const csrfMfa = await issueCsrf(app, host, jar);
  const mfa = await request(app.getHttpServer())
    .post('/api/v1/auth/mfa/challenge')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', mergeCookies(jar, csrfMfa.cookie))
    .set('x-csrf-token', csrfMfa.token)
    .send({ code })
    .expect(200);
  return {
    body: mfa.body as Record<string, unknown>,
    jar: mergeCookies(jar, mfa.headers['set-cookie']),
  };
}

/**
 * Completes enrollment for accounts that still need MFA (synthetic tests only).
 * Uses the real enroll start/confirm APIs — not a production bypass.
 */
async function completeEnrollmentIfNeeded(
  app: INestApplication,
  host: string,
  email: string,
  jar: string,
): Promise<string> {
  const existing = lookupTotpSecret(host, email);
  if (existing) return existing;

  const jarWithSession = jar;
  const csrfStart = await issueCsrf(app, host, jarWithSession);
  const start = await request(app.getHttpServer())
    .post('/api/v1/auth/mfa/enroll/start')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', mergeCookies(jarWithSession, csrfStart.cookie))
    .set('x-csrf-token', csrfStart.token)
    .send({})
    .expect(200);
  const secretBase32 = start.body.secretBase32 as string;
  assert.ok(secretBase32);
  const code = generateTotpCodeForTests(secretBase32);
  const jarAfterStart = mergeCookies(jarWithSession, start.headers['set-cookie']);
  const csrfConfirm = await issueCsrf(app, host, jarAfterStart);
  await request(app.getHttpServer())
    .post('/api/v1/auth/mfa/enroll/confirm')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', mergeCookies(jarAfterStart, csrfConfirm.cookie))
    .set('x-csrf-token', csrfConfirm.token)
    .send({ code })
    .expect(200);
  registerTotpSecret(host, email, secretBase32);
  return secretBase32;
}

export async function loginSession(
  app: INestApplication,
  host: string,
  creds: { email: string; password: string; totpSecret?: string },
) {
  const csrf = await issueCsrf(app, host);
  let res = await request(app.getHttpServer())
    .post('/api/v1/auth/session')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('User-Agent', E2E_BROWSER_USER_AGENT)
    .set('Cookie', csrf.cookie)
    .set('x-csrf-token', csrf.token)
    .send({ email: creds.email, password: creds.password })
    .expect(200);

  let body = res.body as Record<string, unknown>;
  let jar = cookieHeader(res.headers['set-cookie']);

  if (body.status === 'enrollment_required') {
    const secret = await completeEnrollmentIfNeeded(app, host, creds.email, jar);
    const csrf2 = await issueCsrf(app, host);
    res = await request(app.getHttpServer())
      .post('/api/v1/auth/session')
      .set('Host', host)
      .set('Origin', TEST_ORIGIN)
      .set('User-Agent', E2E_BROWSER_USER_AGENT)
      .set('Cookie', csrf2.cookie)
      .set('x-csrf-token', csrf2.token)
      .send({ email: creds.email, password: creds.password })
      .expect(200);
    body = res.body as Record<string, unknown>;
    jar = cookieHeader(res.headers['set-cookie']);
    assert.equal(body.status, 'mfa_required');
    const done = await completeMfaChallenge(app, host, jar, secret);
    body = done.body;
    jar = done.jar;
  } else if (body.status === 'mfa_required') {
    const secret = creds.totpSecret ?? lookupTotpSecret(host, creds.email) ?? '';
    assert.ok(secret, 'mfa_required without registered TOTP secret');
    const done = await completeMfaChallenge(app, host, jar, secret);
    body = done.body;
    jar = done.jar;
  }

  assert.equal(body.status, 'authenticated');

  const csrfFinal = await request(app.getHttpServer())
    .get('/api/v1/auth/csrf')
    .set('Host', host)
    .set('Cookie', jar)
    .expect(200);
  return {
    body,
    cookies: mergeCookies(jar, csrfFinal.headers['set-cookie']),
    csrfToken: csrfFinal.body.csrfToken as string,
  };
}

/** Seed platform account + activate TOTP (dev endpoints). Returns credentials for platformLoginSession. */
export async function seedPlatformAdminWithMfa(
  app: INestApplication,
  host: string,
  email: string,
  password = 'Platform-Admin-99!',
): Promise<{ id: string; email: string; password: string; totpSecret: string }> {
  const seeded = await postUnsafe(
    app,
    host,
    '/api/v1/platform/dev/seed-platform-account',
    { email, password },
    201,
  );
  const id = seeded.body.id as string;
  const csrf = await issueCsrf(app, host);
  const activated = await request(app.getHttpServer())
    .post('/api/v1/platform/dev/activate-platform-mfa')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', csrf.cookie)
    .set('x-csrf-token', csrf.token)
    .send({ accountId: id, emailLabel: email })
    .expect(200);
  assert.ok(typeof activated.body.totpSecret === 'string');
  return { id, email, password, totpSecret: activated.body.totpSecret as string };
}

/** Full platform MFA login → cookie jar for privileged control-plane routes. */
export async function platformLoginSession(
  app: INestApplication,
  host: string,
  creds: { email: string; password: string; totpSecret: string },
): Promise<{ cookies: string; csrfToken: string; accountId: string }> {
  const csrf = await issueCsrf(app, host);
  const login = await request(app.getHttpServer())
    .post('/api/v1/platform/auth/session')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('User-Agent', E2E_BROWSER_USER_AGENT)
    .set('Cookie', csrf.cookie)
    .set('x-csrf-token', csrf.token)
    .send({ email: creds.email, password: creds.password })
    .expect(200);
  assert.equal(login.body.status, 'mfa_required');
  let jar = mergeCookies(csrf.cookie, login.headers['set-cookie']);
  assert.match(jar, /ms_platform_mfa_challenge=/);

  const csrfMfa = await issueCsrf(app, host, jar);
  const code = generatePlatformTotpCodeForTests(creds.totpSecret);
  const mfa = await request(app.getHttpServer())
    .post('/api/v1/platform/auth/mfa/challenge')
    .set('Host', host)
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', mergeCookies(jar, csrfMfa.cookie))
    .set('x-csrf-token', csrfMfa.token)
    .send({ code })
    .expect(200);
  assert.equal(mfa.body.status, 'authenticated');
  jar = mergeCookies(jar, mfa.headers['set-cookie']);
  assert.match(jar, /platform_session=/);

  const csrfFinal = await issueCsrf(app, host, jar);
  return {
    cookies: mergeCookies(jar, csrfFinal.cookie),
    csrfToken: csrfFinal.token,
    accountId: mfa.body.accountId as string,
  };
}
