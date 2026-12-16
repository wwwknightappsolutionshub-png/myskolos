#!/usr/bin/env node
/**
 * Multi-campus branch switcher verification (School A fixture).
 * Run after: local-acceptance-second-campus-fixture.ts apply
 */
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import http from 'node:http';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const webRequire = createRequire(join(root, 'apps', 'web', 'package.json'));
const { chromium } = webRequire('@playwright/test');
const { Secret, TOTP } = webRequire('otpauth');

const credPath =
  process.env.LOCAL_ACCEPTANCE_CREDENTIALS ||
  join(process.env.LOCALAPPDATA || '', 'MySkolOS', 'local-acceptance', 'credentials.json');

const statePath = join(process.env.LOCALAPPDATA || '', 'MySkolOS', 'local-acceptance', 'campus-fixture-state.json');
const evidenceDir = join(root, '.playwright', 'campus-switcher-evidence', new Date().toISOString().slice(0, 10));
const checks = [];

function log(id, result, detail) {
  const row = { id, result, detail, at: new Date().toISOString() };
  checks.push(row);
  console.log(JSON.stringify(row));
}

function totp(secret) {
  return new TOTP({ secret: Secret.fromBase32(secret), algorithm: 'SHA1', digits: 6, period: 30 }).generate();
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

function httpReq({ method, path, headers = {}, body, schoolHost, origin }) {
  const payload = body ? JSON.stringify(body) : undefined;
  const resolvedOrigin = origin ?? (schoolHost ? `http://${schoolHost}:3000` : 'http://127.0.0.1:3000');
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: 4000,
        path,
        method,
        headers: {
          Host: schoolHost ?? '127.0.0.1:4000',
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
            json = { raw: text.slice(0, 240) };
          }
          resolve({ status: res.statusCode ?? 0, json, text, headers: res.headers, cookies: mergeCookies(headers.Cookie, res.headers['set-cookie']) });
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
  const csrf = await httpReq({ method: 'GET', path: '/api/v1/auth/csrf', schoolHost: account.host });
  cookies = csrf.cookies;
  await waitTotpBoundary();
  const login = await httpReq({
    method: 'POST',
    path: '/api/v1/auth/session',
    schoolHost: account.host,
    headers: { Cookie: cookies, 'X-CSRF-Token': csrf.json.csrfToken },
    body: { email: account.email, password: account.password },
  });
  cookies = login.cookies;
  if (login.json?.status === 'mfa_required') {
    const csrf2 = await httpReq({ method: 'GET', path: '/api/v1/auth/csrf', schoolHost: account.host, headers: { Cookie: cookies } });
    cookies = csrf2.cookies;
    const mfa = await httpReq({
      method: 'POST',
      path: '/api/v1/auth/mfa/challenge',
      schoolHost: account.host,
      headers: { Cookie: cookies, 'X-CSRF-Token': csrf2.json.csrfToken },
      body: { code: totp(account.totpSecret) },
    });
    cookies = mergeCookies(cookies, mfa.headers['set-cookie']);
  }
  return { cookies, host: account.host, origin: new URL(account.loginUrl).origin };
}

async function patchCampus(session, campusId) {
  const csrf = await httpReq({
    method: 'GET',
    path: '/api/v1/auth/csrf',
    schoolHost: session.host,
    headers: { Cookie: session.cookies },
    origin: session.origin,
  });
  const cookies = mergeCookies(session.cookies, csrf.headers['set-cookie']);
  return httpReq({
    method: 'PATCH',
    path: '/api/v1/school/workspace/campus',
    schoolHost: session.host,
    origin: session.origin,
    headers: { Cookie: cookies, 'X-CSRF-Token': csrf.json.csrfToken },
    body: { campusId },
  });
}

async function getWorkspace(session) {
  return httpReq({
    method: 'GET',
    path: '/api/v1/school/workspace',
    schoolHost: session.host,
    origin: session.origin,
    headers: { Cookie: session.cookies },
  });
}

async function main() {
  if (!existsSync(credPath)) {
    log('setup', 'BLOCKED', { reason: 'credentials missing' });
    process.exit(2);
  }
  if (!existsSync(statePath)) {
    log('fixture', 'BLOCKED', { reason: 'campus fixture not applied', statePath });
    process.exit(2);
  }
  const fixture = JSON.parse(readFileSync(statePath, 'utf8'));
  const creds = JSON.parse(readFileSync(credPath, 'utf8'));
  const admin = creds.accounts.schoolAAdmin;
  const adminB = creds.accounts.schoolBAdmin;
  mkdirSync(evidenceDir, { recursive: true });

  const sessionA = await schoolLogin(admin);
  const sessionB = await schoolLogin(adminB);

  const wsA = await getWorkspace(sessionA);
  const active = (wsA.json.workspace?.campuses ?? []).filter((c) => c.status !== 'inactive');
  const names = (wsA.json.workspace?.campuses ?? []).map((c) => c.name);
  log('api_workspace_multi', wsA.json.workspace?.multiBranch === true && active.length >= 2 ? 'PASS' : 'FAIL', {
    multiBranch: wsA.json.workspace?.multiBranch,
    campusCount: wsA.json.workspace?.campuses?.length,
    names,
    tenantId: wsA.json.tenantId,
  });

  const campusesB = await httpReq({
    method: 'GET',
    path: '/api/v1/school/campuses',
    schoolHost: sessionB.host,
    origin: sessionB.origin,
    headers: { Cookie: sessionB.cookies },
  });
  const bCodes = (campusesB.json.campuses ?? []).map((c) => c.code);
  const bActive = (campusesB.json.campuses ?? []).filter((c) => c.status === 'active');
  const bOk =
    campusesB.status === 200 &&
    bActive.length === 1 &&
    !bCodes.includes('ACCEPT-FIX-B') &&
    !bCodes.includes('ACCEPT-FIX-INACT');
  log('school_b_unchanged', bOk ? 'PASS' : 'FAIL', {
    campusesStatus: campusesB.status,
    activeCount: bActive.length,
    campusCodes: bCodes,
    tenantHost: adminB.host,
  });

  const fakeUuid = '00000000-0000-4000-8000-00000000dead';
  const badMissing = await patchCampus(sessionA, fakeUuid);
  log('patch_nonexistent_campus', badMissing.status === 403 && badMissing.json?.code === 'CAMPUS_NOT_FOUND' ? 'PASS' : 'FAIL', {
    status: badMissing.status,
    code: badMissing.json?.code,
  });

  const inactiveId = fixture.fixture?.inactiveCampusId;
  if (inactiveId) {
    const badInact = await patchCampus(sessionA, inactiveId);
    log('patch_inactive_campus', badInact.status === 403 && badInact.json?.code === 'CAMPUS_INACTIVE' ? 'PASS' : 'FAIL', {
      status: badInact.status,
      code: badInact.json?.code,
    });
  }

  const idsA = (wsA.json.workspace?.campuses ?? []).map((c) => c.id);
  const idsB = (campusesB.json.campuses ?? []).map((c) => c.id);
  const foreignCampusId = fixture.fixture?.activeCampusId;
  const exclusiveOk = foreignCampusId && idsA.includes(foreignCampusId) && !idsB.includes(foreignCampusId);
  let wsB0 = null;
  let wsB1 = null;
  if (exclusiveOk) {
    wsB0 = await getWorkspace(sessionB);
    const cross = await patchCampus(sessionB, foreignCampusId);
    wsB1 = await getWorkspace(sessionB);
    const leaked =
      String(cross.text).includes('Local Accept Branch B') || String(cross.text).includes('ACCEPT-FIX-B');
    const crossOk =
      cross.status === 403 &&
      cross.json?.code === 'CAMPUS_NOT_FOUND' &&
      !leaked &&
      (wsB0.json.workspace?.workspaceCampusId ?? null) === (wsB1.json.workspace?.workspaceCampusId ?? null);
    log('patch_foreign_tenant_campus_id', crossOk ? 'PASS' : 'FAIL', {
      foreignCampusId,
      foreignCode: fixture.fixture?.activeCode ?? 'ACCEPT-FIX-B',
      authenticatedHost: sessionB.host,
      status: cross.status,
      code: cross.json?.code,
      workspaceUnchanged: crossOk,
    });
  } else {
    log('patch_foreign_tenant_campus_id', 'FAIL', {
      reason: 'School A exclusive campus missing from fixture or present on School B',
      foreignCampusId,
      idsA,
      idsB,
    });
  }

  const branchId = fixture.fixture?.activeCampusId;
  const setB = await patchCampus(sessionA, branchId);
  const afterSet = setB.json.workspace;
  const setOk =
    setB.status === 200 &&
    afterSet?.workspaceCampusId === branchId &&
    afterSet?.workspaceCampusName === 'Local Accept Branch B';
  log('patch_valid_campus_persists', setOk ? 'PASS' : 'FAIL', {
    status: setB.status,
    workspaceCampusId: afterSet?.workspaceCampusId,
    workspaceCampusName: afterSet?.workspaceCampusName,
  });

  const clear = await patchCampus(sessionA, null);
  log('patch_clear_all_branches', clear.status === 200 && clear.json.workspace?.workspaceCampusId == null ? 'PASS' : 'FAIL', {
    status: clear.status,
    workspaceCampusId: clear.json.workspace?.workspaceCampusId,
  });

  const counts = await httpReq({
    method: 'GET',
    path: '/api/v1/school/dashboard/overview',
    schoolHost: sessionA.host,
    origin: sessionA.origin,
    headers: { Cookie: sessionA.cookies },
  });
  const countsOk =
    counts.status === 200 &&
    fixture.before.studentProfiles === fixture.afterApply.studentProfiles &&
    fixture.before.studentEnrolments === fixture.afterApply.studentEnrolments &&
    fixture.before.studentInvoices === fixture.afterApply.studentInvoices &&
    fixture.before.feePaymentsPosted === fixture.afterApply.feePaymentsPosted;
  log('operational_records_intact', countsOk ? 'PASS' : 'FAIL', {
    status: counts.status,
    before: fixture.before,
    afterApply: fixture.afterApply,
  });

  const { apiLogin } = await import(pathToFileURL(join(root, 'apps', 'web', 'e2e', 'helpers.ts')).href);
  const jar = await apiLogin({
    origin: sessionA.origin,
    host: admin.host,
    email: admin.email,
    password: admin.password,
    totpSecret: admin.totpSecret,
    tenantId: admin.tenantId ?? '',
  });

  const browser = await chromium.launch({
    headless: true,
    args: ['--host-resolver-rules=MAP accept-a.lab.localhost 127.0.0.1,MAP accept-b.lab.localhost 127.0.0.1'],
  });
  const context = await browser.newContext();
  await context.addCookies(
    jar.cookie.split('; ').filter(Boolean).map((pair) => {
      const eq = pair.indexOf('=');
      return { name: pair.slice(0, eq), value: pair.slice(eq + 1), domain: admin.host, path: '/' };
    }),
  );
  const page = await context.newPage();
  const workspaceWait = page.waitForResponse(
    (r) => r.url().includes('/api/v1/school/workspace') && r.request().method() === 'GET',
    { timeout: 45_000 },
  );
  await page.goto(`${sessionA.origin}/app`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  await workspaceWait;
  await page.waitForTimeout(500);
  const select = page.locator('.ms-branch-select select');
  const dropdownVisible = await select.isVisible({ timeout: 15_000 }).catch(() => false);
  const options = dropdownVisible ? await select.locator('option').allTextContents() : [];
  writeFileSync(join(evidenceDir, 'branch-options.txt'), options.join('\n'), 'utf8');
  await page.screenshot({ path: join(evidenceDir, 'branch-switcher.png'), fullPage: false });

  if (dropdownVisible && branchId) {
    const patchWait = page.waitForResponse(
      (r) => r.url().includes('/api/v1/school/workspace/campus') && r.request().method() === 'PATCH',
    );
    await select.selectOption(branchId);
    await patchWait;
    await sleep(400);
    await page.screenshot({ path: join(evidenceDir, 'branch-selected-b.png'), fullPage: false });
    const wsAfter = await getWorkspace(await schoolLogin(admin));
    log('browser_switch_persists', wsAfter.json.workspace?.workspaceCampusId === branchId ? 'PASS' : 'FAIL', {
      dropdownVisible,
      options,
      workspaceCampusId: wsAfter.json.workspace?.workspaceCampusId,
    });
  } else {
    log('browser_branch_dropdown', dropdownVisible ? 'PARTIAL' : 'FAIL', { options });
  }

  await browser.close();

  writeFileSync(join(evidenceDir, 'results.json'), JSON.stringify({ checks, fixture, evidenceDir }, null, 2));
  const failed = checks.filter((c) => c.result === 'FAIL').length;
  console.log(JSON.stringify({ summary: failed ? 'FAIL' : 'PASS', failed, evidenceDir, statePath }));
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  log('fatal', 'FAIL', { detail: String(e) });
  process.exit(1);
});