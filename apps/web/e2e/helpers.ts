import { readFileSync, existsSync } from 'node:fs';
import http from 'node:http';
import { URL } from 'node:url';
import { expect, type Page, type Browser } from '@playwright/test';
import {
  fillAuthenticatorCode,
  fillPasswordLogin,
  signInButton,
  verifyMfaButton,
} from './locators';

export {
  authenticatorCodeField,
  emailTextbox,
  fillAuthenticatorCode,
  fillPasswordLogin,
  openPublicNav,
  passwordField,
  passwordLoginForm,
  signInButton,
  verifyMfaButton,
} from './locators';

export type BrowserCreds = {
  sharedEmail: string;
  schools: {
    a: {
      tenantId: string;
      host: string;
      origin: string;
      email: string;
      password: string;
      totpSecret: string;
    };
    aTeacher: {
      tenantId: string;
      host: string;
      origin: string;
      email: string;
      password: string;
      totpSecret: string;
    };
    b: {
      tenantId: string;
      host: string;
      origin: string;
      email: string;
      password: string;
      totpSecret: string;
    };
    suspended: {
      tenantId: string;
      host: string;
      origin: string;
      email: string;
      password: string;
      totpSecret: string;
    };
  };
};

export type SchoolCred = BrowserCreds['schools']['a'];

/** Loopback origin for marketing/platform pages in the Playwright harness. */
export function playwrightLoopbackOrigin(): string {
  return (
    process.env.PLAYWRIGHT_BASE_URL ??
    `http://127.0.0.1:${process.env.PLAYWRIGHT_WEB_PORT ?? '3000'}`
  );
}

function totpApi(): typeof import('otpauth') {
  // Lazy require keeps Playwright browser context free of Node-only imports at type time.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('otpauth') as typeof import('otpauth');
}

function totpNow(secretBase32: string): string {
  const { Secret, TOTP } = totpApi();
  return new TOTP({
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(secretBase32),
  }).generate();
}

/** Wait until the next 30s TOTP period (plus small skew) so rapid re-logins stay valid. */
async function waitForNextTotpWindow(): Promise<void> {
  const { TOTP } = totpApi();
  const remaining = TOTP.remaining({ period: 30 });
  await new Promise((r) => setTimeout(r, remaining + 50));
}

/**
 * Merge Cookie / Set-Cookie fragments. Last write wins per name; empty values clear
 * (Express clearCookie). Matches apps/api HTTP E2E helpers so MFA challenge cookies
 * are not dropped when session cookies are cleared.
 */
export function mergeCookies(...parts: Array<string | string[] | undefined>): string {
  const map = new Map<string, string>();
  const ingest = (raw: string) => {
    const segments =
      raw.includes('Path=') || raw.includes('HttpOnly') || raw.includes('Expires=')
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

export function loadCreds(): BrowserCreds {
  const file = process.env.PLAYWRIGHT_CREDENTIALS_FILE;
  if (!file || !existsSync(file)) {
    throw new Error(
      'PLAYWRIGHT_CREDENTIALS_FILE missing — run via `pnpm run test:e2e:browser` (do not skip)',
    );
  }
  return JSON.parse(readFileSync(file, 'utf8')) as BrowserCreds;
}

async function submitPasswordLogin(
  page: Page,
  school: { origin: string; email: string; password: string },
  nextPath: string,
): Promise<{ status?: string }> {
  await page.goto(`${school.origin}/login?next=${encodeURIComponent(nextPath)}`);
  await fillPasswordLogin(page, school.email, school.password);
  await expect(signInButton(page)).toBeEnabled();
  const loginResponse = page.waitForResponse(
    (res) => res.url().includes('/api/v1/auth/login') && res.request().method() === 'POST',
    { timeout: 45_000 },
  );
  await signInButton(page).click();
  const res = await loginResponse;
  if (res.status() !== 200) {
    const body = await res.text().catch(() => '');
    throw new Error(`Login failed: HTTP ${res.status()} ${body.slice(0, 300)}`);
  }
  return (await res.json()) as { status?: string };
}

async function completeTotpChallenge(page: Page, secretBase32: string): Promise<void> {
  await fillAuthenticatorCode(page, totpNow(secretBase32));
  const mfaResponse = page.waitForResponse(
    (r) => r.url().includes('/api/v1/auth/mfa/challenge') && r.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await verifyMfaButton(page).click();
  const mfaRes = await mfaResponse;
  if (mfaRes.status() !== 200) {
    const body = await mfaRes.text().catch(() => '');
    throw new Error(`MFA failed: HTTP ${mfaRes.status()} ${body.slice(0, 300)}`);
  }
}

/**
 * Completes mandatory MFA enrollment UI for accounts that have not yet enabled TOTP
 * (e.g. freshly provisioned portal users). Returns the activated secret for later logins.
 */
export async function completeMfaEnrollmentUi(page: Page): Promise<string> {
  await expect(page.getByRole('heading', { name: 'Set up authenticator' })).toBeVisible({
    timeout: 20_000,
  });
  const secret = (await page.getByLabel('Authenticator secret').innerText()).trim();
  expect(secret.length).toBeGreaterThan(10);
  await fillAuthenticatorCode(page, totpNow(secret));
  const confirm = page.waitForResponse(
    (r) => r.url().includes('/api/v1/auth/mfa/enroll/confirm') && r.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await page.getByRole('button', { name: 'Confirm and enable' }).click();
  expect((await confirm).status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Authenticator enabled' })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole('button', { name: 'Continue to sign in' }).click();
  return secret;
}

/**
 * Password + MFA (and first-time enrollment when required) then assert destination heading.
 */
export async function loginViaUi(
  page: Page,
  school: { origin: string; email: string; password: string; totpSecret?: string },
  opts: { next: string; heading: string; exactHeading?: boolean },
): Promise<{ totpSecret: string }> {
  let secret = school.totpSecret?.trim() || '';
  let body = await submitPasswordLogin(page, school, opts.next);

  if (body.status === 'enrollment_required') {
    await expect(page).toHaveURL(/\/app\/security\/mfa/, { timeout: 20_000 });
    secret = await completeMfaEnrollmentUi(page);
    body = await submitPasswordLogin(page, school, opts.next);
  }

  if (body.status === 'mfa_required') {
    if (!secret) {
      throw new Error('loginViaUi: mfa_required but no totpSecret available');
    }
    try {
      await completeTotpChallenge(page, secret);
    } catch {
      // Fresh challenge (single-use). Prefer a short boundary wait over a full 30s stall.
      const { TOTP } = totpApi();
      const remaining = TOTP.remaining({ period: 30 });
      if (remaining < 3_000) await waitForNextTotpWindow();
      else await new Promise((r) => setTimeout(r, 400));
      body = await submitPasswordLogin(page, school, opts.next);
      expect(body.status).toBe('mfa_required');
      await completeTotpChallenge(page, secret);
    }
  } else if (body.status === 'enrollment_required') {
    throw new Error('loginViaUi: still enrollment_required after enroll confirm');
  } else if (body.status !== 'authenticated') {
    // Mandatory MFA should never issue full auth from password alone.
    throw new Error(`loginViaUi: unexpected login status ${body.status ?? 'undefined'}`);
  }

  await expect(
    page.getByRole('heading', { name: opts.heading, exact: opts.exactHeading ?? true }),
  ).toBeVisible({ timeout: 20_000 });
  return { totpSecret: secret };
}

export async function loginAs(
  page: Page,
  school: SchoolCred,
  opts?: { expectError?: boolean },
): Promise<void> {
  if (opts?.expectError) {
    await page.goto(`${school.origin}/login?next=/app/setup`);
    await fillPasswordLogin(page, school.email, school.password);
    const loginResponse = page.waitForResponse(
      (res) => res.url().includes('/api/v1/auth/login') && res.request().method() === 'POST',
      { timeout: 20_000 },
    );
    await signInButton(page).click();
    const res = await loginResponse;
    expect(res.status()).toBeGreaterThanOrEqual(400);
    await expect(page.getByText(/Unable to sign in/i)).toBeVisible({ timeout: 10_000 });
    return;
  }

  await loginViaUi(page, school, { next: '/app/setup', heading: 'School setup' });
}

/**
 * Browser-side fetch (uses Chromium host-resolver for *.test.localhost).
 * Prefer this over page.request / Playwright APIRequestContext on Windows,
 * where Node DNS does not resolve *.localhost.
 */
export async function pageFetch(
  page: Page,
  path: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<{ status: number; body: string; json: () => unknown }> {
  const result = await page.evaluate(
    async ({ path: p, method, headers, body }) => {
      const res = await fetch(p, {
        method: method || 'GET',
        headers,
        body,
        credentials: 'include',
        cache: 'no-store',
      });
      const text = await res.text();
      return { status: res.status, body: text };
    },
    {
      path,
      method: init.method,
      headers: init.headers,
      body: init.body,
    },
  );
  return {
    status: result.status,
    body: result.body,
    json: () => JSON.parse(result.body) as unknown,
  };
}

type LoopbackResponse = {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
};

/**
 * Node HTTP against 127.0.0.1 with Host/Origin of the synthetic school.
 * Avoids ENOTFOUND for *.test.localhost on Windows Node DNS.
 */
export function loopbackRequest(
  school: Pick<SchoolCred, 'host' | 'origin'>,
  method: string,
  path: string,
  opts: { headers?: Record<string, string>; body?: string } = {},
): Promise<LoopbackResponse> {
  const originUrl = new URL(school.origin);
  const port = Number(originUrl.port || 3000);
  const hostHeader = `${school.host}:${port}`;
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method,
        // A reused keep-alive socket was left half-closed, and the next call
        // waited until the whole test clock ran out.
        agent: false,
        timeout: 20_000,
        headers: {
          Host: hostHeader,
          Origin: school.origin,
          ...(opts.body ? { 'Content-Length': Buffer.byteLength(opts.body) } : {}),
          ...opts.headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('timeout', () => {
      req.destroy(new Error(`loopback ${method} ${path} timed out`));
    });
    req.on('error', reject);
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

/** Direct Nest API (port from API_INTERNAL_URL). Used for login + Origin allowlist negatives. */
export function apiDirectRequest(
  school: Pick<SchoolCred, 'host' | 'origin'>,
  method: string,
  path: string,
  opts: {
    headers?: Record<string, string>;
    body?: string;
    /** When true, Host is the API bind address (spoof tests). Default: school host like HTTP E2E. */
    spoofApiHost?: boolean;
  } = {},
): Promise<LoopbackResponse> {
  const apiBase = process.env.API_INTERNAL_URL || 'http://127.0.0.1:4000';
  const apiUrl = new URL(apiBase);
  const port = Number(apiUrl.port || 4000);
  const hostHeader = opts.spoofApiHost ? `${apiUrl.hostname}:${port}` : school.host;
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: apiUrl.hostname,
        port,
        path,
        method,
        agent: false,
        timeout: 20_000,
        headers: {
          Host: hostHeader,
          'X-Forwarded-Host': school.host,
          Origin: school.origin,
          ...(opts.body ? { 'Content-Length': Buffer.byteLength(opts.body) } : {}),
          ...opts.headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('timeout', () => {
      req.destroy(new Error(`api ${method} ${path} timed out`));
    });
    req.on('error', reject);
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

/**
 * Full school session via Nest directly (avoids Next Set-Cookie coalesce quirks).
 * Host-only cookies apply across ports for the same school host.
 */
export async function apiLogin(school: SchoolCred): Promise<{ cookie: string; csrf: string }> {
  expect(school.totpSecret).toBeTruthy();

  const csrfRes = await apiDirectRequest(school, 'GET', '/api/v1/auth/csrf');
  expect(csrfRes.status).toBe(200);
  const csrfBody = JSON.parse(csrfRes.body) as { csrfToken: string };
  let jar = mergeCookies(csrfRes.headers['set-cookie']);

  const loginRes = await apiDirectRequest(school, 'POST', '/api/v1/auth/login', {
    headers: {
      'x-csrf-token': csrfBody.csrfToken,
      Cookie: jar,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ email: school.email, password: school.password }),
  });
  expect(loginRes.status).toBe(200);
  jar = mergeCookies(jar, loginRes.headers['set-cookie']);
  const loginBody = JSON.parse(loginRes.body) as { status?: string };
  expect(loginBody.status).toBe('mfa_required');
  expect(jar).toMatch(/ms_mfa_challenge=/);

  let mfaRes: LoopbackResponse | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) {
      // Prior challenge was consumed on failed verify — re-login for a fresh challenge.
      await waitForNextTotpWindow();
      const csrfRetry = await apiDirectRequest(school, 'GET', '/api/v1/auth/csrf');
      jar = mergeCookies(csrfRetry.headers['set-cookie']);
      const loginRetry = await apiDirectRequest(school, 'POST', '/api/v1/auth/login', {
        headers: {
          'x-csrf-token': (JSON.parse(csrfRetry.body) as { csrfToken: string }).csrfToken,
          Cookie: jar,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ email: school.email, password: school.password }),
      });
      expect(loginRetry.status).toBe(200);
      jar = mergeCookies(jar, loginRetry.headers['set-cookie']);
    }

    const csrfMfaRes = await apiDirectRequest(school, 'GET', '/api/v1/auth/csrf', {
      headers: { Cookie: jar },
    });
    const csrfMfa = JSON.parse(csrfMfaRes.body) as { csrfToken: string };
    jar = mergeCookies(jar, csrfMfaRes.headers['set-cookie']);

    mfaRes = await apiDirectRequest(school, 'POST', '/api/v1/auth/mfa/challenge', {
      headers: {
        'x-csrf-token': csrfMfa.csrfToken,
        Cookie: jar,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ code: totpNow(school.totpSecret) }),
    });
    if (mfaRes.status === 200) break;
  }
  expect(mfaRes!.status).toBe(200);
  jar = mergeCookies(jar, mfaRes!.headers['set-cookie']);

  const csrf2 = await apiDirectRequest(school, 'GET', '/api/v1/auth/csrf', {
    headers: { Cookie: jar },
  });
  const csrf2Body = JSON.parse(csrf2.body) as { csrfToken: string };
  return { cookie: mergeCookies(jar, csrf2.headers['set-cookie']), csrf: csrf2Body.csrfToken };
}

export async function contextForOrigin(browser: Browser, origin: string) {
  return browser.newContext({ baseURL: origin });
}
