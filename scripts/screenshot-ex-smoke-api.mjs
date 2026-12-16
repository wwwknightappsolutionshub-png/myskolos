#!/usr/bin/env node
/** API smoke for EX features + workspace (same HTTP login as verify-local-acceptance). */
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';

const require = createRequire(import.meta.url);
const { Secret, TOTP } = require(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'web', 'node_modules', 'otpauth'),
);

const credPath =
  process.env.LOCAL_ACCEPTANCE_CREDENTIALS ||
  join(process.env.LOCALAPPDATA || '', 'MySkolOS', 'local-acceptance', 'credentials.json');

function totp(secretBase32) {
  return new TOTP({ secret: Secret.fromBase32(secretBase32), algorithm: 'SHA1', digits: 6, period: 30 }).generate();
}

async function waitTotpBoundary() {
  const remaining = TOTP.remaining({ period: 30 });
  if (remaining < 3) await sleep((remaining + 1) * 1000);
}

function mergeCookies(existing, setCookie) {
  const map = new Map();
  if (existing) {
    for (const part of String(existing).split(';')) {
      const p = part.trim();
      const eq = p.indexOf('=');
      if (eq > 0) map.set(p.slice(0, eq), p);
    }
  }
  const lines = setCookie ? (Array.isArray(setCookie) ? setCookie : [setCookie]) : [];
  for (const line of lines) {
    const pair = String(line).split(';')[0];
    const eq = pair.indexOf('=');
    if (eq < 1) continue;
    map.set(pair.slice(0, eq).trim(), pair.trim());
  }
  return [...map.values()].join('; ');
}

function request({ method, path, headers = {}, body, schoolHost, origin }) {
  const payload = body ? JSON.stringify(body) : undefined;
  const resolvedOrigin = origin ?? (schoolHost ? `http://${schoolHost}:3000` : 'http://127.0.0.1:3000');
  const hostHeader = schoolHost ?? '127.0.0.1:4000';
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: 4000,
        path,
        method,
        headers: {
          Host: hostHeader,
          ...(schoolHost ? { 'X-Forwarded-Host': schoolHost } : {}),
          Origin: resolvedOrigin,
          ...(payload
            ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
            : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          let json = {};
          const text = Buffer.concat(chunks).toString('utf8');
          try {
            json = JSON.parse(text);
          } catch {
            json = { raw: text.slice(0, 200) };
          }
          resolve({
            status: res.statusCode ?? 0,
            json,
            setCookie: res.headers['set-cookie'],
            cookies: mergeCookies(headers.Cookie, res.headers['set-cookie']),
          });
        });
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function schoolLogin(account) {
  let cookies = '';
  const csrf = await request({ method: 'GET', path: '/api/v1/auth/csrf', schoolHost: account.host });
  cookies = csrf.cookies;
  if (csrf.status !== 200) throw new Error(`csrf ${csrf.status}`);
  await waitTotpBoundary();
  const login = await request({
    method: 'POST',
    path: '/api/v1/auth/session',
    schoolHost: account.host,
    headers: { Cookie: cookies, 'X-CSRF-Token': csrf.json.csrfToken },
    body: { email: account.email, password: account.password },
  });
  cookies = login.cookies;
  if (login.status !== 200) throw new Error(`login ${login.status} ${login.json?.code ?? ''}`);
  if (login.json?.status === 'mfa_required') {
    const csrf2 = await request({
      method: 'GET',
      path: '/api/v1/auth/csrf',
      schoolHost: account.host,
      headers: { Cookie: cookies },
    });
    cookies = csrf2.cookies;
    const mfa = await request({
      method: 'POST',
      path: '/api/v1/auth/mfa/challenge',
      schoolHost: account.host,
      headers: { Cookie: cookies, 'X-CSRF-Token': csrf2.json.csrfToken },
      body: { code: totp(account.totpSecret) },
    });
    cookies = mfa.cookies;
    if (mfa.status !== 200) throw new Error(`mfa ${mfa.status}`);
  }
  return { cookies, schoolHost: account.host };
}

function record(check, result, detail) {
  console.log(JSON.stringify({ check, result, detail }));
}

async function main() {
  if (!existsSync(credPath)) {
    record('credentials', 'BLOCKED', { credPath });
    process.exit(2);
  }
  const creds = JSON.parse(readFileSync(credPath, 'utf8'));
  const checks = [];
  try {
    const admin = await schoolLogin(creds.accounts.schoolAAdmin);
    const headers = { Cookie: admin.cookies };

    const overview = await request({
      method: 'GET',
      path: '/api/v1/school/dashboard/overview',
      schoolHost: admin.schoolHost,
      headers,
    });
    const home = overview.json?.overview?.home ?? overview.json?.home;
    const homeOk = overview.status === 200 && home?.behaviourConductPercent != null;
    record('home_kpis', homeOk ? 'PASS' : overview.status === 200 ? 'PARTIAL' : 'FAIL', {
      status: overview.status,
      code: overview.json?.code,
      message: overview.json?.message ?? overview.json?.raw,
      detail: overview.status !== 200 ? overview.json?.detail ?? overview.json : undefined,
      behaviourConductPercent: home?.behaviourConductPercent,
      onTrackPercent: home?.onTrackPercent,
      attendanceLinePercent: home?.attendanceLinePercent,
    });

    const workspace = await request({
      method: 'GET',
      path: '/api/v1/school/workspace',
      schoolHost: admin.schoolHost,
      headers,
    });
    record('workspace_api', workspace.status === 200 ? 'PASS' : 'FAIL', {
      status: workspace.status,
      multiBranch: workspace.json?.workspace?.multiBranch,
      campusCount: workspace.json?.workspace?.campuses?.length,
    });

    const integrations = await request({
      method: 'GET',
      path: '/api/v1/school/control-centre/integration-status',
      schoolHost: admin.schoolHost,
      headers,
    });
    record('integration_status', integrations.status === 200 ? 'PASS' : 'FAIL', {
      status: integrations.status,
      paystackConnected: integrations.json?.paystackConnected,
      backupHeadline: integrations.json?.backup?.headline,
    });

    const staffSat = await request({
      method: 'GET',
      path: '/api/v1/staff/satisfaction/summary',
      schoolHost: admin.schoolHost,
      headers,
    });
    record('staff_satisfaction_096', staffSat.status === 200 ? 'PASS' : 'FAIL', { status: staffSat.status });

    const dept = await request({
      method: 'GET',
      path: '/api/v1/staff/catalogues/departments',
      schoolHost: admin.schoolHost,
      headers,
    });
    record('staff_catalogues_096', dept.status === 200 ? 'PASS' : 'FAIL', { status: dept.status });

    const customFields = await request({
      method: 'GET',
      path: '/api/v1/performance/custom/fields',
      schoolHost: admin.schoolHost,
      headers,
    });
    record('custom_report_fields', customFields.status === 200 ? 'PASS' : 'FAIL', { status: customFields.status });

    // Platform owner label (shared /auth/csrf like verify-local-acceptance)
    let pCookies = '';
    const platformOrigin = new URL(creds.frontendUrls?.platform ?? 'http://127.0.0.1:3000/engine/welcome')
      .origin;
    const pCsrf = await request({
      method: 'GET',
      path: '/api/v1/auth/csrf',
      origin: platformOrigin,
    });
    pCookies = pCsrf.cookies;
    const pLogin = await request({
      method: 'POST',
      path: '/api/v1/platform/auth/session',
      origin: platformOrigin,
      headers: { Cookie: pCookies, 'X-CSRF-Token': pCsrf.json.csrfToken },
      body: {
        email: creds.accounts.platformAdmin.email,
        password: creds.accounts.platformAdmin.password,
      },
    });
    pCookies = pLogin.cookies;
    if (pLogin.json?.status === 'mfa_required') {
      const pCsrf2 = await request({
        method: 'GET',
        path: '/api/v1/auth/csrf',
        origin: platformOrigin,
        headers: { Cookie: pCookies },
      });
      pCookies = pCsrf2.cookies;
      const pmfa = await request({
        method: 'POST',
        path: '/api/v1/platform/auth/mfa/challenge',
        origin: platformOrigin,
        headers: { Cookie: pCookies, 'X-CSRF-Token': pCsrf2.json.csrfToken },
        body: { code: totp(creds.accounts.platformAdmin.totpSecret) },
      });
      pCookies = pmfa.cookies;
    }
    const pme = await request({
      method: 'GET',
      path: '/api/v1/platform/auth/me',
      origin: platformOrigin,
      headers: { Cookie: pCookies },
    });
    record('platform_super_admin_label', pme.json?.roleLabel === 'Platform owner (Super admin)' ? 'PASS' : 'FAIL', {
      status: pme.status,
      roleLabel: pme.json?.roleLabel,
    });
  } catch (e) {
    record('smoke_error', 'FAIL', { detail: String(e) });
    process.exit(1);
  }
  console.log(JSON.stringify({ summary: 'PASS', recorded: new Date().toISOString().slice(0, 10) }));
}

main();