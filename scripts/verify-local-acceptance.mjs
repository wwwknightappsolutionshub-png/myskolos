#!/usr/bin/env node
/**
 * Local acceptance API smoke (no secret printing).
 * Uses loopback HTTP with Host / X-Forwarded-Host (Windows Node cannot resolve *.localhost).
 */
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

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const credPath =
  process.env.LOCAL_ACCEPTANCE_CREDENTIALS ||
  join(process.env.LOCALAPPDATA || '', 'MySkolOS', 'local-acceptance', 'credentials.json');

function totp(secretBase32) {
  return new TOTP({
    secret: Secret.fromBase32(secretBase32),
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
  }).generate();
}

async function waitTotpBoundary() {
  const remaining = TOTP.remaining({ period: 30 });
  if (remaining < 3) await sleep((remaining + 1) * 1000);
}

function mergeCookies(existing, setCookie) {
  const map = new Map();
  const ingest = (raw) => {
    if (!raw) return;
    const segments = Array.isArray(raw)
      ? raw.flatMap((s) => String(s).split(/,(?=\s*[^;]+=)/))
      : String(raw).split(';').map((s) => s.trim());
    // Prefer first name=value of each Set-Cookie line
    const lines = Array.isArray(raw) ? raw : [raw];
    for (const line of lines) {
      const pair = String(line).split(';')[0];
      const eq = pair.indexOf('=');
      if (eq < 1) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (!name) continue;
      map.set(name, `${name}=${value}`);
    }
  };
  if (existing) {
    for (const part of String(existing).split(';')) {
      const p = part.trim();
      const eq = p.indexOf('=');
      if (eq > 0) map.set(p.slice(0, eq), p);
    }
  }
  ingest(setCookie);
  return [...map.values()].join('; ');
}

function request({ apiHost, apiPort, method, path, headers = {}, body, schoolHost, origin }) {
  const payload = body ? JSON.stringify(body) : undefined;
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: apiHost,
        port: apiPort,
        path,
        method,
        headers: {
          Host: schoolHost || `${apiHost}:${apiPort}`,
          ...(schoolHost ? { 'X-Forwarded-Host': schoolHost } : {}),
          ...(origin ? { Origin: origin } : {}),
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
          const text = Buffer.concat(chunks).toString('utf8');
          let json;
          try {
            json = JSON.parse(text);
          } catch {
            json = { raw: text.slice(0, 240) };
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

function record(name, ok, detail) {
  console.log(JSON.stringify({ check: name, result: ok ? 'PASS' : 'FAIL', detail }));
  return ok;
}

async function schoolLogin(api, account) {
  const origin = `http://${account.host}:3000`;
  let cookies = '';
  const csrf = await request({
    ...api,
    method: 'GET',
    path: '/api/v1/auth/csrf',
    schoolHost: account.host,
    origin,
    headers: cookies ? { Cookie: cookies } : {},
  });
  cookies = mergeCookies(cookies, csrf.setCookie);
  if (csrf.status !== 200) return { ok: false, stage: 'csrf', status: csrf.status };
  const token = csrf.json.csrfToken;
  await waitTotpBoundary();
  const login = await request({
    ...api,
    method: 'POST',
    path: '/api/v1/auth/session',
    schoolHost: account.host,
    origin,
    headers: { Cookie: cookies, 'X-CSRF-Token': token },
    body: { email: account.email, password: account.password },
  });
  cookies = mergeCookies(cookies, login.setCookie);
  if (login.status !== 200) {
    return { ok: false, stage: 'login', status: login.status, code: login.json?.code || login.json?.status };
  }
  if (login.json?.status === 'mfa_required') {
    const csrf2 = await request({
      ...api,
      method: 'GET',
      path: '/api/v1/auth/csrf',
      schoolHost: account.host,
      origin,
      headers: { Cookie: cookies },
    });
    cookies = mergeCookies(cookies, csrf2.setCookie);
    const mfa = await request({
      ...api,
      method: 'POST',
      path: '/api/v1/auth/mfa/challenge',
      schoolHost: account.host,
      origin,
      headers: { Cookie: cookies, 'X-CSRF-Token': csrf2.json.csrfToken },
      body: { code: totp(account.totpSecret) },
    });
    cookies = mergeCookies(cookies, mfa.setCookie);
    if (mfa.status !== 200) {
      return { ok: false, stage: 'mfa', status: mfa.status, code: mfa.json?.code };
    }
  }
  const me = await request({
    ...api,
    method: 'GET',
    path: '/api/v1/auth/me',
    schoolHost: account.host,
    origin,
    headers: { Cookie: cookies },
  });
  const roles = Array.isArray(me.json?.roles) ? me.json.roles : [];
  return {
    ok: me.status === 200,
    stage: 'me',
    status: me.status,
    cookies,
    host: account.host,
    origin,
    roles,
  };
}

async function platformLogin(api, account) {
  // Platform shares GET /api/v1/auth/csrf (same as browserApi).
  const origin = 'http://127.0.0.1:3000';
  let cookies = '';
  const csrf = await request({
    ...api,
    method: 'GET',
    path: '/api/v1/auth/csrf',
    origin,
  });
  cookies = mergeCookies(cookies, csrf.setCookie);
  if (csrf.status !== 200) return { ok: false, stage: 'csrf', status: csrf.status };
  await waitTotpBoundary();
  const login = await request({
    ...api,
    method: 'POST',
    path: '/api/v1/platform/auth/session',
    origin,
    headers: { Cookie: cookies, 'X-CSRF-Token': csrf.json.csrfToken },
    body: { email: account.email, password: account.password },
  });
  cookies = mergeCookies(cookies, login.setCookie);
  if (login.status !== 200) {
    return { ok: false, stage: 'login', status: login.status, code: login.json?.code || login.json?.status };
  }
  if (login.json?.status === 'mfa_required') {
    const csrf2 = await request({
      ...api,
      method: 'GET',
      path: '/api/v1/auth/csrf',
      origin,
      headers: { Cookie: cookies },
    });
    cookies = mergeCookies(cookies, csrf2.setCookie);
    const mfa = await request({
      ...api,
      method: 'POST',
      path: '/api/v1/platform/auth/mfa/challenge',
      origin,
      headers: { Cookie: cookies, 'X-CSRF-Token': csrf2.json.csrfToken },
      body: { code: totp(account.totpSecret) },
    });
    cookies = mergeCookies(cookies, mfa.setCookie);
    if (mfa.status !== 200) {
      return { ok: false, stage: 'mfa', status: mfa.status, code: mfa.json?.code };
    }
  }
  const me = await request({
    ...api,
    method: 'GET',
    path: '/api/v1/platform/auth/me',
    origin,
    headers: { Cookie: cookies },
  });
  return { ok: me.status === 200, stage: 'me', status: me.status };
}

async function main() {
  if (!existsSync(credPath)) {
    console.error(JSON.stringify({ result: 'BLOCKED', reason: 'credentials file missing', credPath }));
    process.exit(2);
  }
  const creds = JSON.parse(readFileSync(credPath, 'utf8'));
  const apiUrl = new URL(creds.apiBaseUrl || 'http://127.0.0.1:4000');
  const api = { apiHost: apiUrl.hostname, apiPort: Number(apiUrl.port || 4000) };
  let failed = 0;

  const live = await request({ ...api, method: 'GET', path: '/api/v1/health/live' });
  if (!record('api_health_live', live.status === 200, { status: live.status })) failed++;

  const plat = await platformLogin(api, creds.accounts.platformAdmin);
  if (!record('platform_admin_login_mfa', plat.ok, { stage: plat.stage, status: plat.status, code: plat.code }))
    failed++;

  const adminA = await schoolLogin(api, creds.accounts.schoolAAdmin);
  if (!record('school_a_admin_login_mfa', adminA.ok, { stage: adminA.stage, status: adminA.status, code: adminA.code }))
    failed++;

  const cross = await schoolLogin(api, {
    ...creds.accounts.schoolBAdmin,
    host: creds.accounts.schoolAAdmin.host,
  });
  if (
    !record('cross_tenant_school_b_password_on_school_a_denied', !cross.ok, {
      stage: cross.stage,
      status: cross.status,
      code: cross.code,
    })
  )
    failed++;

  const teacher = await schoolLogin(api, creds.accounts.schoolATeacher);
  if (
    !record('school_a_teacher_login_mfa', teacher.ok && teacher.roles.includes('teacher'), {
      stage: teacher.stage,
      status: teacher.status,
      roles: teacher.roles,
    })
  )
    failed++;

  if (teacher.ok) {
    const fees = await request({
      ...api,
      method: 'GET',
      path: '/api/v1/fees/schedules',
      schoolHost: teacher.host,
      origin: teacher.origin,
      headers: { Cookie: teacher.cookies },
    });
    const denied = fees.status === 401 || fees.status === 403;
    if (!record('teacher_fees_schedules_denied', denied, { status: fees.status, code: fees.json?.code }))
      failed++;
  } else {
    record('teacher_fees_schedules_denied', false, { reason: 'teacher login failed' });
    failed++;
  }

  const adminB = await schoolLogin(api, creds.accounts.schoolBAdmin);
  if (!record('school_b_admin_login_mfa', adminB.ok, { stage: adminB.stage, status: adminB.status }))
    failed++;

  if (teacher.ok) {
    const dash = await request({
      ...api,
      method: 'GET',
      path: '/api/v1/school/dashboard/teacher',
      schoolHost: teacher.host,
      origin: teacher.origin,
      headers: { Cookie: teacher.cookies },
    });
    const assignments = dash.json?.context?.formClassAssignments ?? [];
    const hasForm = Array.isArray(assignments) && assignments.some((a) => a.status === 'active');
    if (
      !record('school_a_teacher_form_class_assignment', dash.status === 200 && hasForm, {
        status: dash.status,
        assignmentCount: Array.isArray(assignments) ? assignments.length : 0,
      })
    )
      failed++;
  } else {
    record('school_a_teacher_form_class_assignment', false, { reason: 'teacher login failed' });
    failed++;
  }

  const parent = await schoolLogin(api, creds.accounts.schoolAParent);
  if (
    !record('school_a_parent_login_mfa', parent.ok && parent.roles.includes('parent'), {
      stage: parent.stage,
      status: parent.status,
      roles: parent.roles,
    })
  )
    failed++;
  if (parent.ok) {
    const children = await request({
      ...api,
      method: 'GET',
      path: '/api/v1/portal/children',
      schoolHost: parent.host,
      origin: parent.origin,
      headers: { Cookie: parent.cookies },
    });
    const list = children.json?.children ?? [];
    if (
      !record('school_a_parent_portal_children', children.status === 200 && Array.isArray(list) && list.length >= 1, {
        status: children.status,
        childCount: Array.isArray(list) ? list.length : 0,
        code: children.json?.code,
      })
    )
      failed++;
  } else {
    record('school_a_parent_portal_children', false, { reason: 'parent login failed' });
    failed++;
  }

  const student = await schoolLogin(api, creds.accounts.schoolAStudent);
  if (
    !record('school_a_student_login_mfa', student.ok && student.roles.includes('student'), {
      stage: student.stage,
      status: student.status,
      roles: student.roles,
    })
  )
    failed++;
  if (student.ok) {
    const access = await request({
      ...api,
      method: 'GET',
      path: '/api/v1/portal/staff',
      schoolHost: student.host,
      origin: student.origin,
      headers: { Cookie: student.cookies },
    });
    const deniedStaff = access.status === 401 || access.status === 403;
    if (!record('school_a_student_staff_portal_denied', deniedStaff, { status: access.status }))
      failed++;
  } else {
    record('school_a_student_staff_portal_denied', false, { reason: 'student login failed' });
    failed++;
  }

  const extraKeys = [
    'schoolABursar',
    'schoolAAccounts',
    'schoolAHealthOfficer',
    'schoolALibrarian',
    'schoolAHouseMaster',
    'schoolAStorekeeper',
    'schoolADriver',
    'schoolABusCoordinator',
  ];
  for (const key of extraKeys) {
    const acct = creds.accounts[key];
    if (!acct) {
      record(`school_a_${key}_login_mfa`, false, { reason: 'missing credentials key' });
      failed++;
      continue;
    }
    const session = await schoolLogin(api, acct);
    const hasRole = session.ok && session.roles.includes(acct.role);
    if (
      !record(`school_a_${acct.role}_login_mfa`, hasRole, {
        stage: session.stage,
        status: session.status,
        roles: session.roles,
        expected: acct.role,
      })
    )
      failed++;
    if (session.ok && (acct.role === 'bursar' || acct.role === 'accounts')) {
      const fees = await request({
        ...api,
        method: 'GET',
        path: '/api/v1/fees/schedules',
        schoolHost: session.host,
        origin: session.origin,
        headers: { Cookie: session.cookies },
      });
      if (
        !record(`school_a_${acct.role}_fees_schedules_ok`, fees.status === 200, {
          status: fees.status,
          code: fees.json?.code,
        })
      )
        failed++;
    }
    if (session.ok && (acct.role === 'health_officer' || acct.role === 'storekeeper' || acct.role === 'driver')) {
      const staffPortal = await request({
        ...api,
        method: 'GET',
        path: '/api/v1/portal/staff',
        schoolHost: session.host,
        origin: session.origin,
        headers: { Cookie: session.cookies },
      });
      if (
        !record(`school_a_${acct.role}_staff_portal`, staffPortal.status === 200, {
          status: staffPortal.status,
          code: staffPortal.json?.code,
        })
      )
        failed++;
    }
  }

  if (adminB.ok) {
    const studentsB = await request({
      ...api,
      method: 'GET',
      path: '/api/v1/students',
      schoolHost: adminB.host,
      origin: adminB.origin,
      headers: { Cookie: adminB.cookies },
    });
    const names = JSON.stringify(studentsB.json ?? {}).toLowerCase();
    const leaked = names.includes('acceptportal');
    if (
      !record('school_b_cannot_see_school_a_pupil', studentsB.status === 200 && !leaked, {
        status: studentsB.status,
      })
    )
      failed++;
  } else {
    record('school_b_cannot_see_school_a_pupil', false, { reason: 'school B login failed' });
    failed++;
  }

  console.log(
    JSON.stringify({
      summary: failed === 0 ? 'PASS' : 'FAIL',
      failed,
      credentialsFile: credPath,
      apiBaseUrl: creds.apiBaseUrl,
      frontendPlatform: creds.frontendUrls?.platform,
      frontendSchoolA: creds.frontendUrls?.schoolA,
      frontendSchoolB: creds.frontendUrls?.schoolB,
      windowsDnsNote:
        'System DNS may not resolve *.localhost; Chrome/Edge usually map them. Or add hosts file entries (admin).',
    }),
  );
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(JSON.stringify({ result: 'FAIL', error: err instanceof Error ? err.message : String(err) }));
  process.exit(1);
});
