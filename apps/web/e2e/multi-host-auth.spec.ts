import { test, expect } from '@playwright/test';
import {
  apiLogin,
  apiDirectRequest,
  loadCreds,
  loginAs,
  contextForOrigin,
  pageFetch,
  loopbackRequest,
  fillPasswordLogin,
  fillAuthenticatorCode,
  signInButton,
  verifyMfaButton,
} from './helpers';

const creds = loadCreds();

test.describe.configure({ mode: 'serial' });

test('unauthenticated visitor is redirected from /app to /login', async ({ browser }) => {
  const ctx = await contextForOrigin(browser, creds.schools.a.origin);
  const page = await ctx.newPage();
  await page.goto('/app/setup');
  await expect(page).toHaveURL(/\/welcome/);
  await ctx.close();
});

test('School A and School B can log in with same email and independent passwords', async ({
  browser,
}) => {
  const aCtx = await contextForOrigin(browser, creds.schools.a.origin);
  const aPage = await aCtx.newPage();
  await loginAs(aPage, creds.schools.a);
  await aPage.goto('/app/account');
  await expect(aPage.getByText(creds.sharedEmail)).toBeVisible();

  const bCtx = await contextForOrigin(browser, creds.schools.b.origin);
  const bPage = await bCtx.newPage();
  await loginAs(bPage, creds.schools.b);
  await bPage.goto('/app/account');
  await expect(bPage.getByText(creds.sharedEmail)).toBeVisible();

  await aCtx.close();
  await bCtx.close();
});

test('School A password fails on School A when wrong; non-disclosing failure', async ({
  browser,
}) => {
  const ctx = await contextForOrigin(browser, creds.schools.a.origin);
  const page = await ctx.newPage();
  await loginAs(
    page,
    { ...creds.schools.a, password: 'Definitely-Wrong-Password-99!' },
    { expectError: true },
  );
  await expect(page.getByText(/Unable to sign in/i)).toBeVisible();
  await expect(page.getByText(/Unable to sign in/i)).not.toContainText(
    /not found|no account|unknown user/i,
  );
  await ctx.close();
});

test('School A session cookie cannot access School B /auth/me', async ({ browser }) => {
  const aCtx = await contextForOrigin(browser, creds.schools.a.origin);
  const aPage = await aCtx.newPage();
  await loginAs(aPage, creds.schools.a);

  // Capture School A session cookie values and forcibly attach them on School B host.
  // Real browsers never send host-only School A cookies to School B; this proves the
  // server rejects a transplanted session token even if the cookie jar is poisoned.
  const cookies = await aCtx.cookies();
  const bCtx = await contextForOrigin(browser, creds.schools.b.origin);
  await bCtx.addCookies(
    cookies.map((c) => ({
      name: c.name,
      value: c.value,
      domain: creds.schools.b.host,
      path: c.path || '/',
      httpOnly: c.httpOnly,
      secure: c.secure,
      sameSite: c.sameSite as 'Strict' | 'Lax' | 'None',
      expires: c.expires > 0 ? c.expires : undefined,
    })),
  );
  const bPage = await bCtx.newPage();
  await bPage.goto('/welcome');
  const me = await pageFetch(bPage, '/api/v1/auth/me');
  expect(me.status).toBe(401);
  await bPage.goto('/app/setup');
  await expect(bPage).toHaveURL(/\/welcome/);
  await aCtx.close();
  await bCtx.close();
});

test('logout revokes session; protected page requires login again', async ({ browser }) => {
  const ctx = await contextForOrigin(browser, creds.schools.a.origin);
  const page = await ctx.newPage();
  await loginAs(page, creds.schools.a);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/welcome/);
  await page.goto('/app');
  await expect(page).toHaveURL(/\/welcome/);
  await ctx.close();
});

test('/auth/me returns school-local identity after login', async ({ browser }) => {
  const ctx = await contextForOrigin(browser, creds.schools.a.origin);
  const page = await ctx.newPage();
  await loginAs(page, creds.schools.a);
  const me = await pageFetch(page, '/api/v1/auth/me');
  expect(me.status).toBe(200);
  const body = me.json() as { tenantId: string; email: string; roles: string[] };
  expect(body.tenantId).toBe(creds.schools.a.tenantId);
  expect(body.email).toBe(creds.sharedEmail);
  expect(body.roles).toContain('school_admin');
  await ctx.close();
});

test('open-redirect next= param is rejected', async ({ browser }) => {
  const ctx = await contextForOrigin(browser, creds.schools.a.origin);
  const page = await ctx.newPage();
  await page.goto(`${creds.schools.a.origin}/welcome?next=https://evil.example/phish`);
  await fillPasswordLogin(page, creds.schools.a.email, creds.schools.a.password);
  const loginResponse = page.waitForResponse(
    (res) => res.url().includes('/api/v1/auth/session') && res.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await signInButton(page).click();
  const loginRes = await loginResponse;
  expect(loginRes.status()).toBe(200);
  const loginBody = (await loginRes.json()) as { status?: string };
  expect(loginBody.status).toBe('mfa_required');
  // MFA is mandatory; complete challenge then assert next= external URL was ignored.
  const { Secret, TOTP } = await import('otpauth');
  const code = new TOTP({
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(creds.schools.a.totpSecret),
  }).generate();
  await fillAuthenticatorCode(page, code);
  const mfaResponse = page.waitForResponse(
    (r) => r.url().includes('/api/v1/auth/mfa/challenge') && r.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await verifyMfaButton(page).click();
  expect((await mfaResponse).status()).toBe(200);
  await expect(page).toHaveURL(new RegExp(`${creds.schools.a.host}.*/app`));
  await expect(page).not.toHaveURL(/evil\.example/);
  await ctx.close();
});

test('CSRF missing token rejected; valid CSRF profile patch succeeds', async () => {
  const session = await apiLogin(creds.schools.a);

  const bad = await loopbackRequest(creds.schools.a, 'PATCH', '/api/v1/school/profile', {
    headers: {
      Cookie: session.cookie,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ displayName: 'Should Fail', schoolCode: 'X', phone: '1' }),
  });
  expect(bad.status).toBe(403);

  // Origin allowlist is enforced on Nest. The BFF overwrites Origin from Host, so
  // spoofed Origin is tested against the API directly (trusted loopback peer).
  const evilOrigin = await apiDirectRequest(creds.schools.a, 'PATCH', '/api/v1/school/profile', {
    spoofApiHost: true,
    headers: {
      Origin: 'https://evil.example',
      Cookie: session.cookie,
      'x-csrf-token': session.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ displayName: 'Should Fail Origin', schoolCode: 'X', phone: '1' }),
  });
  expect(evilOrigin.status).toBe(403);
  expect(evilOrigin.body).toMatch(/ORIGIN_REJECTED/);

  const ok = await loopbackRequest(creds.schools.a, 'PATCH', '/api/v1/school/profile', {
    headers: {
      Cookie: session.cookie,
      'x-csrf-token': session.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      displayName: 'Browser School A Updated',
      schoolCode: 'BSA',
      phone: '+2348111111111',
      countryCode: 'NG',
    }),
  });
  expect(ok.status).toBe(200);
  const body = JSON.parse(ok.body) as { profile: { displayName: string } };
  expect(body.profile.displayName).toBe('Browser School A Updated');
});

test('untrusted Host is rejected before Origin/tenant derivation', async () => {
  const port = process.env.PLAYWRIGHT_WEB_PORT ?? '3000';
  const res = await loopbackRequest(
    { host: 'evil.example', origin: `http://evil.example:${port}` },
    'GET',
    '/api/v1/auth/csrf',
  );
  expect(res.status).toBe(403);
  expect(res.body).toMatch(/HOST_UNTRUSTED|HOST_INVALID/);
});

test('client-injected X-Forwarded-Host cannot switch tenant via proxy', async () => {
  const session = await apiLogin(creds.schools.a);

  // Proxy ignores client X-Forwarded-Host; Nest still binds to School A host.
  const me = await loopbackRequest(creds.schools.a, 'GET', '/api/v1/auth/me', {
    headers: {
      Cookie: session.cookie,
      'X-Forwarded-Host': creds.schools.b.host,
      'X-Tenant-Id': creds.schools.b.tenantId,
    },
  });
  expect(me.status).toBe(200);
  const body = JSON.parse(me.body) as { tenantId: string };
  expect(body.tenantId).toBe(creds.schools.a.tenantId);
  expect(body.tenantId).not.toBe(creds.schools.b.tenantId);
});

test('suspended school remains inaccessible', async ({ browser }) => {
  const ctx = await contextForOrigin(browser, creds.schools.suspended.origin);
  const page = await ctx.newPage();
  await page.goto('/welcome');
  await fillPasswordLogin(page, creds.schools.suspended.email, creds.schools.suspended.password);
  const loginResponse = page.waitForResponse(
    (res) => res.url().includes('/api/v1/auth/session') && res.request().method() === 'POST',
  );
  await signInButton(page).click();
  const res = await loginResponse;
  expect(res.status()).toBeGreaterThanOrEqual(400);
  await expect(page.getByText(/Unable to sign in/i)).toBeVisible();
  await page.goto('/app/setup');
  await expect(page).toHaveURL(/\/welcome/);
  await ctx.close();
});
