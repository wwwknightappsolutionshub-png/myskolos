/**
 * Platform-console Playwright helpers for local-acceptance (Target A synthetic).
 * Reuses LOCAL_ACCEPTANCE_CREDENTIALS / AppData credentials and loopback CONTROL_DATABASE_URL only.
 */
import { readFileSync, existsSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { config as loadDotenv } from 'dotenv';
import { expect, type Page } from '@playwright/test';
import { loadCreds, playwrightLoopbackOrigin } from './helpers';

export type PlatformAccountCred = {
  email: string;
  password: string;
  totpSecret: string;
  loginUrl: string;
  id?: string;
};

export type LocalAcceptanceCreds = {
  apiBaseUrl: string;
  frontendUrls: { platform: string };
  accounts: {
    platformAdmin: PlatformAccountCred;
    schoolAAdmin: { tenantId: string; host: string };
    schoolBAdmin: { tenantId: string; host: string };
  };
};

export type PlatformApiSession = {
  cookies: string;
  csrfToken: string;
  accountId: string;
};

type ApiJson = {
  status: number;
  setCookie: string[];
  json: Record<string, unknown>;
  body: string;
};

function totpApi(): typeof import('otpauth') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('otpauth') as typeof import('otpauth');
}

export function totpNow(secretBase32: string): string {
  const { Secret, TOTP } = totpApi();
  return new TOTP({
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(secretBase32),
  }).generate();
}

async function waitForNextTotpWindow(): Promise<void> {
  const { TOTP } = totpApi();
  const remaining = TOTP.remaining({ period: 30 });
  await new Promise((r) => setTimeout(r, remaining + 50));
}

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

function ensureRootEnv(): void {
  const candidates = [
    join(process.cwd(), '.env'),
    join(process.cwd(), '..', '..', '.env'),
    join(process.cwd(), '..', '.env'),
  ];
  for (const p of candidates) {
    if (existsSync(p)) {
      loadDotenv({ path: p });
      break;
    }
  }
}

/** Playwright browser harness (School A/B provision) — not AppData local-acceptance. */
export function playwrightHarnessPlatformCreds(): LocalAcceptanceCreds {
  const schools = loadCreds();
  const webPort = process.env.PLAYWRIGHT_WEB_PORT ?? '3000';
  const api =
    process.env.API_INTERNAL_URL ||
    `http://127.0.0.1:${process.env.PLAYWRIGHT_API_PORT ?? '4000'}`;
  return {
    apiBaseUrl: api,
    frontendUrls: { platform: `http://localhost:${webPort}` },
    accounts: {
      platformAdmin: {
        email: '',
        password: '',
        totpSecret: '',
        loginUrl: `http://localhost:${webPort}/engine/welcome`,
      },
      schoolAAdmin: { tenantId: schools.schools.a.tenantId, host: schools.schools.a.host },
      schoolBAdmin: { tenantId: schools.schools.b.tenantId, host: schools.schools.b.host },
    },
  };
}

export function loadLocalAcceptanceCreds(): LocalAcceptanceCreds {
  const file =
    process.env.LOCAL_ACCEPTANCE_CREDENTIALS ||
    join(process.env.LOCALAPPDATA || '', 'MySkolOS', 'local-acceptance', 'credentials.json');
  if (!existsSync(file)) {
    throw new Error(
      `LOCAL_ACCEPTANCE_CREDENTIALS missing (${file}). Run pnpm seed:local-acceptance first.`,
    );
  }
  return JSON.parse(readFileSync(file, 'utf8')) as LocalAcceptanceCreds;
}

function apiBase(creds: LocalAcceptanceCreds): URL {
  return new URL(creds.apiBaseUrl || process.env.API_INTERNAL_URL || 'http://127.0.0.1:4000');
}

function platformOrigin(creds: LocalAcceptanceCreds): string {
  const login = new URL(creds.frontendUrls.platform);
  return `${login.protocol}//${login.host}`;
}

function apiRequest(
  base: URL,
  method: string,
  path: string,
  opts: { origin: string; headers?: Record<string, string>; body?: unknown } = {
    origin: process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:3000',
  },
): Promise<ApiJson> {
  const payload = opts.body === undefined ? undefined : JSON.stringify(opts.body);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: base.hostname,
        port: Number(base.port || 4000),
        path,
        method,
        agent: false,
        timeout: 20_000,
        headers: {
          Host: `${base.hostname}:${base.port || 4000}`,
          Origin: opts.origin,
          Accept: 'application/json',
          ...(payload
            ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
            : {}),
          ...opts.headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          let json: Record<string, unknown>;
          try {
            json = body ? (JSON.parse(body) as Record<string, unknown>) : {};
          } catch {
            json = {};
          }
          const raw = res.headers['set-cookie'];
          resolve({
            status: res.statusCode ?? 0,
            setCookie: Array.isArray(raw) ? raw : raw ? [raw] : [],
            json,
            body,
          });
        });
      },
    );
    req.on('timeout', () => {
      req.destroy(new Error(`platform api ${method} ${path} timed out`));
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

/** Node-side platform password + MFA session (no secret logging). */
export async function platformApiLogin(
  creds: LocalAcceptanceCreds,
  account: PlatformAccountCred,
): Promise<PlatformApiSession> {
  const base = apiBase(creds);
  const origin = platformOrigin(creds);
  let cookies = '';

  const csrf = await apiRequest(base, 'GET', '/api/v1/auth/csrf', { origin });
  cookies = mergeCookies(cookies, csrf.setCookie);
  if (csrf.status !== 200) throw new Error(`platform csrf failed: ${csrf.status}`);

  await waitForNextTotpWindow();
  const login = await apiRequest(base, 'POST', '/api/v1/platform/auth/session', {
    origin,
    headers: { Cookie: cookies, 'X-CSRF-Token': String(csrf.json.csrfToken ?? '') },
    body: { email: account.email, password: account.password },
  });
  cookies = mergeCookies(cookies, login.setCookie);
  if (login.status !== 200) {
    throw new Error(`platform login failed: ${login.status} ${login.body.slice(0, 120)}`);
  }

  if (login.json.status === 'mfa_required') {
    const csrf2 = await apiRequest(base, 'GET', '/api/v1/auth/csrf', {
      origin,
      headers: { Cookie: cookies },
    });
    cookies = mergeCookies(cookies, csrf2.setCookie);
    const mfa = await apiRequest(base, 'POST', '/api/v1/platform/auth/mfa/challenge', {
      origin,
      headers: { Cookie: cookies, 'X-CSRF-Token': String(csrf2.json.csrfToken ?? '') },
      body: { code: totpNow(account.totpSecret) },
    });
    cookies = mergeCookies(cookies, mfa.setCookie);
    if (mfa.status !== 200) {
      throw new Error(`platform mfa failed: ${mfa.status} ${mfa.body.slice(0, 120)}`);
    }
  }

  const me = await apiRequest(base, 'GET', '/api/v1/platform/auth/me', {
    origin,
    headers: { Cookie: cookies },
  });
  if (me.status !== 200) throw new Error(`platform me failed: ${me.status}`);
  const accountId = String(me.json.accountId ?? me.json.id ?? '');
  if (!accountId) throw new Error('platform me missing accountId');

  const csrfFinal = await apiRequest(base, 'GET', '/api/v1/auth/csrf', {
    origin,
    headers: { Cookie: cookies },
  });
  cookies = mergeCookies(cookies, csrfFinal.setCookie);

  return {
    cookies,
    csrfToken: String(csrfFinal.json.csrfToken ?? ''),
    accountId,
  };
}

export async function seedPlatformAdminWithMfa(
  creds: LocalAcceptanceCreds,
  email: string,
  password: string,
): Promise<PlatformAccountCred & { id: string }> {
  const base = apiBase(creds);
  const origin = platformOrigin(creds);
  const csrf = await apiRequest(base, 'GET', '/api/v1/auth/csrf', { origin });
  const cookies = mergeCookies(csrf.setCookie);
  const seeded = await apiRequest(base, 'POST', '/api/v1/platform/dev/seed-platform-account', {
    origin,
    headers: { Cookie: cookies, 'X-CSRF-Token': String(csrf.json.csrfToken ?? '') },
    body: { email, password },
  });
  if (seeded.status !== 201) {
    throw new Error(`seed-platform-account failed: ${seeded.status} ${seeded.body.slice(0, 160)}`);
  }
  const id = String(seeded.json.id ?? '');
  const csrf2 = await apiRequest(base, 'GET', '/api/v1/auth/csrf', { origin });
  const cookies2 = mergeCookies(csrf2.setCookie);
  const activated = await apiRequest(base, 'POST', '/api/v1/platform/dev/activate-platform-mfa', {
    origin,
    headers: { Cookie: cookies2, 'X-CSRF-Token': String(csrf2.json.csrfToken ?? '') },
    body: { accountId: id, emailLabel: email },
  });
  if (activated.status !== 200 || typeof activated.json.totpSecret !== 'string') {
    throw new Error(`activate-platform-mfa failed: ${activated.status}`);
  }
  const platformLoginOrigin = creds.frontendUrls.platform.replace(/\/$/, '');
  return {
    id,
    email,
    password,
    totpSecret: activated.json.totpSecret,
    loginUrl: `${platformLoginOrigin}/engine/welcome`,
  };
}

export async function createBreakGlassGrant(
  creds: LocalAcceptanceCreds,
  session: PlatformApiSession,
  input: { tenantId: string; purpose: string; ticketRef: string },
): Promise<{ id: string; requesterId: string }> {
  const base = apiBase(creds);
  const origin = platformOrigin(creds);
  const res = await apiRequest(base, 'POST', '/api/v1/platform/support-grants', {
    origin,
    headers: {
      Cookie: session.cookies,
      'X-CSRF-Token': session.csrfToken,
    },
    body: {
      tenantId: input.tenantId,
      purpose: input.purpose,
      ticketRef: input.ticketRef,
      durationMinutes: 30,
      dataDomains: ['tenant_operations'],
      breakGlass: true,
    },
  });
  if (res.status !== 201) {
    throw new Error(`create break-glass failed: ${res.status} ${res.body.slice(0, 200)}`);
  }
  return {
    id: String(res.json.id),
    requesterId: String(res.json.requesterId ?? session.accountId),
  };
}

export async function revokeGrant(
  creds: LocalAcceptanceCreds,
  session: PlatformApiSession,
  grantId: string,
): Promise<void> {
  const base = apiBase(creds);
  const origin = platformOrigin(creds);
  await apiRequest(base, 'POST', `/api/v1/platform/support-grants/${grantId}/revoke`, {
    origin,
    headers: {
      Cookie: session.cookies,
      'X-CSRF-Token': session.csrfToken,
    },
    body: { reason: 'playwright retrospective fixture cleanup' },
  });
}

/**
 * Backdate support_grants.created_at so the grant is past the one-business-day filter.
 * Fail-closed: loopback + school_control only.
 */
export async function backdateGrantCreatedAt(grantId: string, calendarDaysAgo = 5): Promise<void> {
  ensureRootEnv();
  const controlUrl =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const u = new URL(controlUrl);
  const loopback = new Set(['127.0.0.1', 'localhost', '::1']);
  if (!loopback.has(u.hostname.toLowerCase())) {
    throw new Error(
      'REFUSED: CONTROL_DATABASE_URL must be loopback for Playwright fixture backdate',
    );
  }
  const dbName = decodeURIComponent((u.pathname || '').replace(/^\//, '') || '');
  if (dbName !== 'school_control') {
    throw new Error(`REFUSED: control database must be school_control (got ${dbName})`);
  }

  const pkgCandidates = [
    join(process.cwd(), 'packages', 'db', 'package.json'),
    join(process.cwd(), '..', '..', 'packages', 'db', 'package.json'),
    join(process.cwd(), '..', 'packages', 'db', 'package.json'),
  ];
  const pkgJson = pkgCandidates.find((p) => existsSync(p));
  if (!pkgJson) {
    throw new Error('Cannot resolve packages/db for pg (Playwright fixture backdate)');
  }
  const req = createRequire(pkgJson);
  type PgPool = {
    query: (sql: string, params: unknown[]) => Promise<{ rowCount: number | null }>;
    end: () => Promise<void>;
  };
  type PgCtor = new (opts: { connectionString: string; max: number }) => PgPool;
  const { Pool } = req('pg') as { Pool: PgCtor };
  const pool = new Pool({ connectionString: controlUrl, max: 1 });
  try {
    const createdAt = new Date();
    createdAt.setUTCDate(createdAt.getUTCDate() - calendarDaysAgo);
    const result = await pool.query(
      `UPDATE support_grants
       SET created_at = $1
       WHERE id = $2 AND break_glass = true
       RETURNING id`,
      [createdAt.toISOString(), grantId],
    );
    if (!result.rowCount) {
      throw new Error(`backdate: no break-glass grant updated for id=${grantId}`);
    }
  } finally {
    await pool.end();
  }
}

/**
 * Establish a platform browser session on the Playwright web origin.
 * Password + TOTP still run through platformApiLogin (MFA is not skipped).
 * Cookies are bound to the web origin so the Next BFF can forward them.
 */
export async function loginPlatformViaUi(page: Page, account: PlatformAccountCred): Promise<void> {
  const webPort = process.env.PLAYWRIGHT_WEB_PORT;
  const origin = webPort ? `http://localhost:${webPort}` : playwrightLoopbackOrigin();
  const harness = playwrightHarnessPlatformCreds();
  harness.frontendUrls.platform = origin;
  const session = await platformApiLogin(harness, account);
  const cookies = session.cookies
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const eq = part.indexOf('=');
      return {
        name: eq === -1 ? part : part.slice(0, eq),
        value: eq === -1 ? '' : part.slice(eq + 1),
        url: origin,
      };
    })
    .filter((c) => c.name && c.name.toLowerCase() !== 'path' && c.name.toLowerCase() !== 'httponly');
  await page.context().addCookies(cookies);
}
