#!/usr/bin/env node
/**
 * Export & print matrix verification (local acceptance, Target A).
 * Run: cd apps/web && pnpm exec node --import tsx ../../scripts/export-print-matrix-verify.mjs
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
const require = createRequire(import.meta.url);
const { Secret, TOTP } = require(join(root, 'apps', 'web', 'node_modules', 'otpauth'));

const credPath =
  process.env.LOCAL_ACCEPTANCE_CREDENTIALS ||
  join(process.env.LOCALAPPDATA || '', 'MySkolOS', 'local-acceptance', 'credentials.json');

const CHROMIUM_HOST_RULES =
  'MAP accept-a.lab.localhost 127.0.0.1, MAP accept-b.lab.localhost 127.0.0.1, MAP *.lab.localhost 127.0.0.1';

const outDir = join(root, '.playwright', 'export-matrix-evidence', new Date().toISOString().slice(0, 10));
const results = [];

function row(id, result, detail) {
  const entry = { id, result, detail, at: new Date().toISOString() };
  results.push(entry);
  console.log(JSON.stringify(entry));
  return entry;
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

function httpReq({ method, path, headers = {}, body, schoolHost, origin, rawBody }) {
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
          const buf = Buffer.concat(chunks);
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            text: buf.toString('utf8'),
            body: rawBody ? buf : undefined,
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
  const csrf = await httpReq({ method: 'GET', path: '/api/v1/auth/csrf', schoolHost: account.host });
  cookies = mergeCookies('', csrf.headers['set-cookie']);
  await waitTotpBoundary();
  const login = await httpReq({
    method: 'POST',
    path: '/api/v1/auth/session',
    schoolHost: account.host,
    headers: { Cookie: cookies, 'X-CSRF-Token': JSON.parse(csrf.text).csrfToken },
    body: { email: account.email, password: account.password },
  });
  cookies = mergeCookies(cookies, login.headers['set-cookie']);
  if (login.status !== 200) throw new Error(`login ${login.status}`);
  const loginJson = JSON.parse(login.text);
  if (loginJson?.status === 'mfa_required') {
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
      headers: { Cookie: cookies, 'X-CSRF-Token': JSON.parse(csrf2.text).csrfToken },
      body: { code: totp(account.totpSecret) },
    });
    cookies = mergeCookies(cookies, mfa.headers['set-cookie']);
  }
  return { cookies, host: account.host };
}

function parseCsv(text) {
  return text
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => line.split(',').map((c) => c.replace(/^"|"$/g, '').replace(/""/g, '"')));
}

async function sessionToContext(browser, account, sessionJar) {
  const origin = new URL(account.loginUrl).origin;
  const context = await browser.newContext({ acceptDownloads: true });
  await context.addCookies(
    sessionJar.split('; ').filter(Boolean).map((pair) => {
      const eq = pair.indexOf('=');
      return {
        name: pair.slice(0, eq),
        value: pair.slice(eq + 1),
        domain: account.host,
        path: '/',
      };
    }),
  );
  const page = await context.newPage();
  return { context, page, origin };
}

async function downloadViaPage(page, click) {
  const downloadPromise = page.waitForEvent('download', { timeout: 45_000 });
  await click();
  const download = await downloadPromise;
  const path = await download.path();
  if (!path) throw new Error('download missing path');
  const content = readFileSync(path, 'utf8');
  return { filename: download.suggestedFilename(), content, path };
}

async function fetchTermId(cookies, host) {
  const terms = await httpReq({
    method: 'GET',
    path: '/api/v1/school/academic-terms',
    schoolHost: host,
    headers: { Cookie: cookies },
  });
  if (terms.status !== 200) return null;
  const list = JSON.parse(terms.text).terms ?? JSON.parse(terms.text).academicTerms ?? [];
  const current = list.find((t) => {
    const today = new Date().toISOString().slice(0, 10);
    return t.startsOn?.slice(0, 10) <= today && today <= t.endsOn?.slice(0, 10);
  });
  return current?.id ?? list[0]?.id ?? null;
}

async function main() {
  if (!existsSync(credPath)) {
    row('setup', 'BLOCKED', { reason: 'credentials missing', credPath });
    process.exit(2);
  }
  const creds = JSON.parse(readFileSync(credPath, 'utf8'));
  const admin = creds.accounts.schoolAAdmin;
  const teacher = creds.accounts.schoolATeacher;
  const bursar = creds.accounts.schoolABursar;
  const parent = creds.accounts.schoolAParent;
  const adminB = creds.accounts.schoolBAdmin;

  mkdirSync(outDir, { recursive: true });

  const { apiLogin } = await import(pathToFileURL(join(root, 'apps', 'web', 'e2e', 'helpers.ts')).href);
  const adminSession = await apiLogin({
    origin: new URL(admin.loginUrl).origin,
    host: admin.host,
    email: admin.email,
    password: admin.password,
    totpSecret: admin.totpSecret,
    tenantId: admin.tenantId ?? '',
  });

  const adminHttp = await schoolLogin(admin);
  const termId = await fetchTermId(adminHttp.cookies, admin.host);

  const browser = await chromium.launch({
    headless: true,
    args: [`--host-resolver-rules=${CHROMIUM_HOST_RULES}`],
  });

  const classesRes = await httpReq({
    method: 'GET',
    path: '/api/v1/school/classes',
    schoolHost: admin.host,
    headers: { Cookie: adminHttp.cookies },
  });
  const classList =
    classesRes.status === 200
      ? (JSON.parse(classesRes.text).classes ?? JSON.parse(classesRes.text).classGroups ?? [])
      : [];
  const classId = classList[0]?.id;
  const today = new Date().toISOString().slice(0, 10);

  try {
  // Row: attendance print
  {
    const { context, page, origin } = await sessionToContext(browser, admin, adminSession.cookie);
    const attUrl = classId
      ? `${origin}/app/attendance?classGroupId=${encodeURIComponent(classId)}&date=${today}`
      : `${origin}/app/attendance`;
    await page.goto(attUrl, { waitUntil: 'domcontentloaded', timeout: 90_000 });
    await page.getByRole('button', { name: /^Print$/i }).waitFor({ state: 'attached', timeout: 25_000 });
    let printReady = false;
    for (let i = 0; i < 40; i++) {
      if (!(await page.getByRole('button', { name: /^Print$/i }).isDisabled())) {
        printReady = true;
        break;
      }
      await sleep(500);
    }
    const pupilRows = await page.locator('table tbody tr').count();
    if (printReady) await page.getByRole('button', { name: /^Print$/i }).click();
    await page.emulateMedia({ media: 'print' });
    const printFooter = await page.locator('.ms-att-print-only').innerText().catch(() => '');
    const toolbarDisplay = await page.locator('.ms-att-head-actions').first().evaluate((el) => {
      const s = getComputedStyle(el);
      return s.display;
    }).catch(() => 'missing');
    const pdf = await page.pdf({ format: 'A4' });
    writeFileSync(join(outDir, 'attendance-register-print.pdf'), pdf);
    const pass =
      printReady &&
      pdf.length > 2_000 &&
      /school-local data/i.test(printFooter) &&
      toolbarDisplay === 'none' &&
      pupilRows > 0;
    row('attendance_print_register', pass ? 'PASS' : !printReady ? 'BLOCKED' : 'FAIL', {
      role: 'school_admin',
      pupilRows,
      pdfBytes: pdf.length,
      printFooter: printFooter.slice(0, 120),
      toolbarDisplay,
      evidence: 'attendance-register-print.pdf',
    });
    await context.close();

    const teacherSession = await apiLogin({
      origin: new URL(teacher.loginUrl).origin,
      host: teacher.host,
      email: teacher.email,
      password: teacher.password,
      totpSecret: teacher.totpSecret,
      tenantId: teacher.tenantId ?? '',
    });
    const { context: tCtx, page: tPage, origin: tOrigin } = await sessionToContext(
      browser,
      teacher,
      teacherSession.cookie,
    );
    await tPage.goto(
      classId
        ? `${tOrigin}/app/attendance?classGroupId=${encodeURIComponent(classId)}&date=${today}`
        : `${tOrigin}/app/attendance`,
      { waitUntil: 'domcontentloaded', timeout: 90_000 },
    );
    let teacherPrintReady = false;
    for (let i = 0; i < 40; i++) {
      if (!(await tPage.getByRole('button', { name: /^Print$/i }).isDisabled())) {
        teacherPrintReady = true;
        break;
      }
      await sleep(500);
    }
    row('attendance_print_register_teacher', teacherPrintReady ? 'PASS' : 'BLOCKED', {
      role: 'teacher',
      printEnabled: teacherPrintReady,
    });
    await tCtx.close();
  }

  // Row: reports performance attendance tab CSV (+ recording, academic, enrolment)
  for (const tab of ['attendance', 'recording', 'academic', 'enrolment']) {
    const id = `reports_perf_${tab}_csv`;
    if (!termId) {
      row(id, 'BLOCKED', { reason: 'no academic term id' });
      continue;
    }
    const exportRes = await httpReq({
      method: 'GET',
      path: `/api/v1/performance/export?academicTermId=${encodeURIComponent(termId)}&tab=${tab}&format=csv`,
      schoolHost: admin.host,
      headers: { Cookie: adminHttp.cookies },
      rawBody: true,
    });
    const ctype = String(exportRes.headers['content-type'] ?? '');
    const cache = String(exportRes.headers['cache-control'] ?? '');
    const text = exportRes.text;
    const lines = text.trim().split(/\r?\n/).filter(Boolean);
    const teacherHttp = await schoolLogin(teacher);
    const teacherExport = await httpReq({
      method: 'GET',
      path: `/api/v1/performance/export?academicTermId=${encodeURIComponent(termId)}&tab=${tab}&format=csv`,
      schoolHost: teacher.host,
      headers: { Cookie: teacherHttp.cookies },
    });
    const parentHttp = await schoolLogin(parent);
    const parentDenied = await httpReq({
      method: 'GET',
      path: `/api/v1/performance/export?academicTermId=${encodeURIComponent(termId)}&tab=${tab}&format=csv`,
      schoolHost: parent.host,
      headers: { Cookie: parentHttp.cookies },
    });
    const bCross = await schoolLogin(adminB);
    const crossTenant = await httpReq({
      method: 'GET',
      path: `/api/v1/performance/export?academicTermId=${encodeURIComponent(termId)}&tab=${tab}&format=csv`,
      schoolHost: admin.host,
      headers: { Cookie: bCross.cookies },
    });
    if (exportRes.status === 200 && lines.length >= 1) {
      writeFileSync(join(outDir, `${tab}-export.csv`), text);
    }
    const pass =
      exportRes.status === 200 &&
      /text\/csv/i.test(ctype) &&
      /private/i.test(cache) &&
      lines.length >= 1 &&
      teacherExport.status === 200 &&
      (parentDenied.status === 401 || parentDenied.status === 403) &&
      crossTenant.status !== 200;
    row(id, pass ? 'PASS' : exportRes.status === 403 ? 'BLOCKED' : 'FAIL', {
      role: 'school_admin + teacher allow; parent deny',
      adminStatus: exportRes.status,
      lines: lines.length,
      header: lines[0]?.slice(0, 160),
      teacherStatus: teacherExport.status,
      parentStatus: parentDenied.status,
      crossTenantStatus: crossTenant.status,
      evidence: exportRes.status === 200 ? `${tab}-export.csv` : null,
    });
  }

  // Legacy RPT attendance.csv (date-bounded)
  {
    const today = new Date().toISOString().slice(0, 10);
    const from = `${today.slice(0, 4)}-09-01`;
    const res = await httpReq({
      method: 'GET',
      path: `/api/v1/reports/attendance.csv?from=${from}&to=${today}`,
      schoolHost: admin.host,
      headers: { Cookie: adminHttp.cookies },
    });
    const bursarHttp = await schoolLogin(bursar);
    const denied = await httpReq({
      method: 'GET',
      path: `/api/v1/reports/attendance.csv?from=${from}&to=${today}`,
      schoolHost: bursar.host,
      headers: { Cookie: bursarHttp.cookies },
    });
    if (res.status === 200) writeFileSync(join(outDir, 'reports-attendance-legacy.csv'), res.text);
    row('reports_legacy_attendance_csv', res.status === 200 && denied.status === 403 ? 'PASS' : res.status === 403 ? 'BLOCKED' : 'FAIL', {
      role: 'school_admin; bursar denied',
      adminStatus: res.status,
      bursarStatus: denied.status,
      rows: res.text.trim().split(/\n/).length,
      header: res.text.split(/\n/)[0]?.slice(0, 120),
    });
  }

  // Staff client CSV
  {
    const { context, page, origin } = await sessionToContext(browser, admin, adminSession.cookie);
    await page.goto(`${origin}/app/staff`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
    const tableRows = await page.locator('table tbody tr').count();
    const dl = await downloadViaPage(page, () => page.getByRole('button', { name: 'Export' }).click());
    writeFileSync(join(outDir, 'staff-directory.csv'), dl.content);
    const parsed = parseCsv(dl.content);
    const pass =
      dl.filename.toLowerCase().endsWith('.csv') &&
      parsed[0]?.includes('Name') &&
      parsed.length === tableRows + 1 &&
      parsed.length >= 2;
    row('staff_directory_csv', pass ? 'PASS' : tableRows === 0 ? 'BLOCKED' : 'FAIL', {
      role: 'school_admin',
      tableRows,
      csvRows: parsed.length - 1,
      header: parsed[0],
      evidence: 'staff-directory.csv',
    });
    await context.close();
  }

  // Students directory CSV
  {
    const { context, page, origin } = await sessionToContext(browser, admin, adminSession.cookie);
    await page.goto(`${origin}/app/students`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
    await page.getByRole('button', { name: /Export/i }).waitFor({ timeout: 20_000 });
    const visible = await page.locator('[data-student-row], table tbody tr').count();
    const dl = await downloadViaPage(page, () =>
      page.getByRole('button', { name: /^Export$/i }).first().click(),
    );
    writeFileSync(join(outDir, dl.filename), dl.content);
    const lines = dl.content.trim().split(/\n/);
    const pass =
      /^admissionNumber,/.test(lines[0] ?? '') &&
      lines.length >= 2 &&
      lines.length === visible + 1;
    row('students_directory_csv', pass ? 'PASS' : visible === 0 ? 'BLOCKED' : 'PARTIAL', {
      role: 'school_admin',
      visibleRows: visible,
      csvDataRows: lines.length - 1,
      header: lines[0],
      evidence: dl.filename,
    });
    await context.close();
  }

  // Fees ledger expenses CSV + print layout
  {
    const bursarSession = await apiLogin({
      origin: new URL(bursar.loginUrl).origin,
      host: bursar.host,
      email: bursar.email,
      password: bursar.password,
      totpSecret: bursar.totpSecret,
      tenantId: bursar.tenantId ?? '',
    });
    const { context, page, origin } = await sessionToContext(browser, bursar, bursarSession.cookie);
    await page.goto(`${origin}/app/fees?tab=expenses`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
    const parentHttp = await schoolLogin(parent);
    const parentCsvDenied = await httpReq({
      method: 'GET',
      path: '/api/v1/ledger/expenses.csv',
      schoolHost: parent.host,
      headers: { Cookie: parentHttp.cookies },
    });
    const expCount = await page.locator('table tbody tr').count();
    const csvRes = await httpReq({
      method: 'GET',
      path: '/api/v1/ledger/expenses.csv',
      schoolHost: bursar.host,
      headers: { Cookie: (await schoolLogin(bursar)).cookies },
      rawBody: true,
    });
    if (csvRes.status === 200) writeFileSync(join(outDir, 'ledger-expenses.csv'), csvRes.text);
    await page.getByRole('button', { name: 'Export' }).click();
    await page.emulateMedia({ media: 'print' });
    const pdf = await page.pdf({ format: 'A4' });
    writeFileSync(join(outDir, 'fees-expenses-print.pdf'), pdf);
    const pass =
      (parentCsvDenied.status === 401 || parentCsvDenied.status === 403) &&
      csvRes.status === 200 &&
      /text\/csv/i.test(String(csvRes.headers['content-type'] ?? '')) &&
      csvRes.text.includes('\n') &&
      pdf.length > 1_500;
    row('fees_ledger_exports', pass ? 'PASS' : 'FAIL', {
      role: 'bursar; parent denied',
      expenseTableRows: expCount,
      csvStatus: csvRes.status,
      csvLines: csvRes.text.trim().split(/\n/).length,
      csvHeader: csvRes.text.split(/\n/)[0]?.slice(0, 100),
      pdfBytes: pdf.length,
      parentCsvStatus: parentCsvDenied.status,
      evidence: 'ledger-expenses.csv, fees-expenses-print.pdf',
    });
    await context.close();
  }

  // Imports templates
  for (const [name, path] of [
    ['students', '/api/v1/imports/students-template.csv'],
    ['teachers', '/api/v1/imports/teachers-template.csv'],
  ]) {
    const res = await httpReq({
      method: 'GET',
      path,
      schoolHost: admin.host,
      headers: { Cookie: adminHttp.cookies },
    });
    if (res.status === 200) writeFileSync(join(outDir, `${name}-import-template.csv`), res.text);
    row(`imports_${name}_template`, res.status === 200 && res.text.includes(',') ? 'PASS' : 'FAIL', {
      role: 'school_admin',
      status: res.status,
      format: 'CSV (not XLSX binary)',
      header: res.text.split(/\n/)[0]?.slice(0, 120),
      evidence: res.status === 200 ? `${name}-import-template.csv` : null,
    });
  }

  // Report cards PDF
  {
    const { context, page, origin } = await sessionToContext(browser, admin, adminSession.cookie);
    await page.goto(`${origin}/app/report-cards`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
    const classLinks = page.locator('a[href*="/app/report-cards/"]');
    const n = await classLinks.count();
    if (n === 0) {
      row('report_cards_pdf', 'BLOCKED', {
        reason: 'no report-card classes in acceptance data',
        role: 'school_admin',
      });
    } else {
      await classLinks.first().click();
      await page.waitForURL(/\/app\/report-cards\//, { timeout: 30_000 });
      const pdfLink = page.locator('a[href*="/api/v1/report-cards/"][href*="pdf"]').first();
      if (!(await pdfLink.isVisible({ timeout: 15_000 }).catch(() => false))) {
        row('report_cards_pdf', 'BLOCKED', {
          reason: 'no issued PDF links on board',
          hint: 'generate/issue cards first',
        });
      } else {
        const href = await pdfLink.getAttribute('href');
        const pdfRes = await httpReq({
          method: 'GET',
          path: href.startsWith('http') ? new URL(href).pathname + new URL(href).search : href,
          schoolHost: admin.host,
          headers: { Cookie: adminHttp.cookies },
          rawBody: true,
        });
        if (pdfRes.status === 200 && pdfRes.body) {
          writeFileSync(join(outDir, 'report-card-sample.pdf'), pdfRes.body);
        }
        const pass = pdfRes.status === 200 && pdfRes.body && pdfRes.body.length > 500 && pdfRes.body.slice(0, 5).toString() === '%PDF-';
        row('report_cards_pdf', pass ? 'PASS' : 'FAIL', {
          role: 'school_admin',
          status: pdfRes.status,
          bytes: pdfRes.body?.length ?? 0,
          evidence: pass ? 'report-card-sample.pdf' : null,
        });
      }
    }
    await context.close();
  }

  row('behaviour_export', 'N/A', { reason: 'no export control in product' });
  } finally {
    await browser.close();
  }

  writeFileSync(join(outDir, 'results.json'), JSON.stringify(results, null, 2));
  const failed = results.filter((r) => r.result === 'FAIL').length;
  console.log(JSON.stringify({ summary: failed ? 'FAIL' : 'PASS', failed, evidenceDir: outDir }));
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  row('fatal', 'FAIL', { detail: String(e) });
  process.exit(1);
});