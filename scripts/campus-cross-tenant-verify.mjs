#!/usr/bin/env node
/**
 * School B session + School A exclusive campus UUID on PATCH /school/workspace/campus.
 * Requires ACCEPT-FIX-B fixture applied (see campus-fixture-state.json).
 */
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { Secret, TOTP } = require(join(root, 'apps', 'web', 'node_modules', 'otpauth'));

const credPath =
  process.env.LOCAL_ACCEPTANCE_CREDENTIALS ||
  join(process.env.LOCALAPPDATA || '', 'MySkolOS', 'local-acceptance', 'credentials.json');
const statePath = join(process.env.LOCALAPPDATA || '', 'MySkolOS', 'local-acceptance', 'campus-fixture-state.json');
const evidenceDir = join(root, '.playwright', 'campus-switcher-evidence', `${new Date().toISOString().slice(0, 10)}-cross-tenant`);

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
  const payload = body !== undefined ? JSON.stringify(body) : undefined;
  const resolvedOrigin = origin ?? `http://${schoolHost}:3000`;
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: 4000,
        path,
        method,
        headers: {
          Host: schoolHost,
          'X-Forwarded-Host': schoolHost,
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
            json = { raw: text };
          }
          resolve({ status: res.statusCode ?? 0, json, text, headers: res.headers });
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
  cookies = mergeCookies('', csrf.headers['set-cookie']);
  await waitTotpBoundary();
  const login = await httpReq({
    method: 'POST',
    path: '/api/v1/auth/session',
    schoolHost: account.host,
    headers: { Cookie: cookies, 'X-CSRF-Token': csrf.json.csrfToken },
    body: { email: account.email, password: account.password },
  });
  cookies = mergeCookies(cookies, login.headers['set-cookie']);
  if (login.json?.status === 'mfa_required') {
    const csrf2 = await httpReq({
      method: 'GET',
      path: '/api/v1/auth/csrf',
      schoolHost: account.host,
      headers: { Cookie: cookies },
    });
    cookies = mergeCookies(cookies, csrf2.headers['set-cookie']);
    const mfa = await httpReq({
      method: 'POST',
      path: '/api/v1/auth/mfa/challenge',
      schoolHost: account.host,
      headers: { Cookie: cookies, 'X-CSRF-Token': csrf2.json.csrfToken },
      body: { code: totp(account.totpSecret) },
    });
    cookies = mergeCookies(cookies, mfa.headers['set-cookie']);
  }
  const origin = new URL(account.loginUrl).origin;
  return { cookies, host: account.host, origin, tenantId: account.tenantId };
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
  const res = await httpReq({
    method: 'GET',
    path: '/api/v1/school/workspace',
    schoolHost: session.host,
    origin: session.origin,
    headers: { Cookie: session.cookies },
  });
  return res;
}

async function listCampuses(session) {
  return httpReq({
    method: 'GET',
    path: '/api/v1/school/campuses',
    schoolHost: session.host,
    origin: session.origin,
    headers: { Cookie: session.cookies },
  });
}

async function main() {
  if (!existsSync(credPath) || !existsSync(statePath)) {
    console.log(JSON.stringify({ result: 'BLOCKED', reason: 'credentials or fixture state missing' }));
    process.exit(2);
  }
  const fixture = JSON.parse(readFileSync(statePath, 'utf8'));
  const foreignCampusId = fixture.fixture?.activeCampusId;
  const foreignCode = fixture.fixture?.activeCode ?? 'ACCEPT-FIX-B';
  if (!foreignCampusId) {
    console.log(JSON.stringify({ result: 'BLOCKED', reason: 'fixture activeCampusId missing' }));
    process.exit(2);
  }

  const creds = JSON.parse(readFileSync(credPath, 'utf8'));
  const adminA = creds.accounts.schoolAAdmin;
  const adminB = creds.accounts.schoolBAdmin;

  const sessionA = await schoolLogin(adminA);
  const sessionB = await schoolLogin(adminB);

  const campusesA = await listCampuses(sessionA);
  const campusesB = await listCampuses(sessionB);
  const idsA = (campusesA.json.campuses ?? []).map((c) => c.id);
  const idsB = (campusesB.json.campuses ?? []).map((c) => c.id);
  const aHasForeign = idsA.includes(foreignCampusId);
  const bHasForeign = idsB.includes(foreignCampusId);

  const wsA0 = await getWorkspace(sessionA);
  const wsB0 = await getWorkspace(sessionB);
  const beforeB = wsB0.json.workspace?.workspaceCampusId ?? null;
  const beforeA = wsA0.json.workspace?.workspaceCampusId ?? null;

  const attack = await patchCampus(sessionB, foreignCampusId);
  const wsA1 = await getWorkspace(sessionA);
  const wsB1 = await getWorkspace(sessionB);
  const afterB = wsB1.json.workspace?.workspaceCampusId ?? null;
  const afterA = wsA1.json.workspace?.workspaceCampusId ?? null;

  const leakedName =
    attack.text.includes('Local Accept Branch B') || attack.text.includes(foreignCode);
  const pass =
    aHasForeign &&
    !bHasForeign &&
    attack.status === 403 &&
    attack.json?.code === 'CAMPUS_NOT_FOUND' &&
    !leakedName &&
    beforeB === afterB &&
    beforeA === afterA &&
    wsB0.json.tenantId === wsB1.json.tenantId &&
    wsA0.json.tenantId !== wsB0.json.tenantId;

  mkdirSync(evidenceDir, { recursive: true });
  const evidence = {
    result: pass ? 'PASS' : 'FAIL',
    foreignCampusId,
    foreignCode,
    schoolAExclusive: aHasForeign && !bHasForeign,
    authenticatedTenantB: { host: adminB.host, tenantId: wsB0.json.tenantId },
    authenticatedTenantA: { host: adminA.host, tenantId: wsA0.json.tenantId },
    request: {
      method: 'PATCH',
      path: '/api/v1/school/workspace/campus',
      body: { campusId: foreignCampusId },
      host: adminB.host,
    },
    response: { status: attack.status, code: attack.json?.code, message: attack.json?.message },
    workspaceBefore: { schoolA: beforeA, schoolB: beforeB },
    workspaceAfter: { schoolA: afterA, schoolB: afterB },
    disclosureCheck: { leakedForeignCampusNameOrCode: leakedName },
    campusIdsSchoolB: idsB,
    campusIdsSchoolA: idsA,
  };
  writeFileSync(join(evidenceDir, 'cross-tenant-evidence.json'), JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify(evidence));
  process.exit(pass ? 0 : 1);
}

main().catch((e) => {
  console.log(JSON.stringify({ result: 'FAIL', error: String(e) }));
  process.exit(1);
});