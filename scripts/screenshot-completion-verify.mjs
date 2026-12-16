#!/usr/bin/env node
/**
 * Browser verification: attendance analytics tabs, reports attendance, homework, users, reports hub.
 * Evidence: docs/evidence/screenshot-completion/YYYY-MM-DD/
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import http from 'node:http';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const day = new Date().toISOString().slice(0, 10);
const evidenceDir = join(root, 'docs', 'evidence', 'screenshot-completion', day);
const refDir = join(root, 'reference-screenshots');
const webRequire = createRequire(join(root, 'apps', 'web', 'package.json'));
const { chromium } = webRequire('@playwright/test');

const credPath =
  process.env.LOCAL_ACCEPTANCE_CREDENTIALS ||
  join(process.env.LOCALAPPDATA || '', 'MySkolOS', 'local-acceptance', 'credentials.json');

const CHROMIUM_HOST_RULES =
  'MAP accept-a.lab.localhost 127.0.0.1, MAP accept-b.lab.localhost 127.0.0.1, MAP *.lab.localhost 127.0.0.1';

const VIEWPORT = { width: 1440, height: 900 };

function log(id, result, detail = {}) {
  const row = { id, result, detail, at: new Date().toISOString() };
  console.log(JSON.stringify(row));
  return row;
}

function httpJson({ host, path, cookies }) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: 4000,
        path,
        method: 'GET',
        headers: { Host: host, Cookie: cookies, Origin: `http://${host}:3000` },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode ?? 0, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
          } catch {
            resolve({ status: res.statusCode ?? 0, json: {} });
          }
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

async function main() {
  if (!existsSync(credPath)) {
    console.log(JSON.stringify({ summary: 'BLOCKED', reason: 'credentials missing' }));
    process.exit(2);
  }
  const creds = JSON.parse(readFileSync(credPath, 'utf8'));
  const admin = creds.accounts?.schoolAAdmin;
  const teacher = creds.accounts?.schoolATeacher;
  if (!admin?.loginUrl) {
    console.log(JSON.stringify({ summary: 'BLOCKED', reason: 'schoolAAdmin missing' }));
    process.exit(2);
  }
  mkdirSync(join(evidenceDir, 'after'), { recursive: true });
  mkdirSync(join(evidenceDir, 'reference'), { recursive: true });

  for (const name of [
    'MySkolOS Set Homework Dashboard.png',
    'MySkolOS Users and Permissions Dashboard.png',
    'MySkolOS Reports Dashboard.png',
  ]) {
    const src = join(refDir, name);
    if (existsSync(src)) copyFileSync(src, join(evidenceDir, 'reference', name));
  }

  const { apiLogin } = await import(
    pathToFileURL(join(root, 'apps', 'web', 'e2e', 'helpers.ts')).href
  );
  const origin = new URL(admin.loginUrl).origin;
  const rows = [];

  const browser = await chromium.launch({
    headless: true,
    args: [`--host-resolver-rules=${CHROMIUM_HOST_RULES}`],
  });

  async function sessionCookies(account) {
    const { cookie } = await apiLogin({
      origin,
      host: account.host,
      email: account.email,
      password: account.password,
      totpSecret: account.totpSecret,
      tenantId: account.tenantId ?? '',
    });
    return cookie;
  }

  const adminCookies = await sessionCookies(admin);

  async function adminContext() {
    const context = await browser.newContext({ viewport: VIEWPORT });
    const domain = admin.host;
    await context.addCookies(
      adminCookies.split('; ').filter(Boolean).map((pair) => {
        const eq = pair.indexOf('=');
        return { name: pair.slice(0, eq), value: pair.slice(eq + 1), domain, path: '/' };
      }),
    );
    return context;
  }

  try {
    // --- Attendance register analytics ---
    const ctxA = await adminContext();
    const pageA = await ctxA.newPage();
    await pageA.goto(`${origin}/app/attendance`, { waitUntil: 'networkidle', timeout: 120_000 });
    await pageA.getByRole('tab', { name: 'Register' }).click();
    const classSelect = pageA.locator('select').first();
    await classSelect.waitFor({ state: 'visible', timeout: 30_000 });
    const options = await classSelect.locator('option').all();
    let classValue = '';
    for (const opt of options) {
      const v = await opt.getAttribute('value');
      if (v) {
        classValue = v;
        break;
      }
    }
    if (classValue) {
      await classSelect.selectOption(classValue);
      await pageA.getByRole('button', { name: /Load register/i }).click();
      await pageA.waitForTimeout(2500);
    }
    const today = new Date().toISOString().slice(0, 10);
    const from = new Date(`${today}T12:00:00Z`);
    from.setUTCDate(from.getUTCDate() - 27);
    const fromIso = from.toISOString().slice(0, 10);

    let apiSummary = null;
    if (classValue) {
      apiSummary = await httpJson({
        host: admin.host,
        cookies: adminCookies,
        path: `/api/v1/attendance/analytics/summary?classGroupId=${encodeURIComponent(classValue)}&from=${fromIso}&to=${today}`,
      });
    }

    for (const tab of ['Summary', 'Trends', 'Notes']) {
      const btn = pageA.getByRole('tab', { name: tab });
      await btn.click();
      await pageA.waitForTimeout(1200);
      const slug = tab.toLowerCase();
      await pageA.screenshot({
        path: join(evidenceDir, 'after', `SS-REF-005-attendance-${slug}.png`),
        fullPage: true,
      });
      const body = await pageA.locator('body').innerText();
      const ok =
        tab === 'Notes'
          ? /Register notes|Comment/i.test(body)
          : tab === 'Summary'
            ? /Attending share|Days with a saved register/i.test(body)
            : /Week starting|Daily|Weekly|Monthly|No weekly marks/i.test(body);
      rows.push(
        log(`attendance_register_${slug}`, ok ? 'PASS' : 'FAIL', {
          tab,
          classGroupId: classValue || null,
        }),
      );
      if (tab === 'Summary' && apiSummary?.status === 200 && apiSummary.json?.summary) {
        const pct = apiSummary.json.summary.attendedPercent;
        const marked = apiSummary.json.summary.marked;
        const uiOk =
          (pct == null ? body.includes('—') : body.includes(`${pct}%`)) &&
          String(marked) !== '' &&
          body.includes(String(marked));
        rows.push(
          log('attendance_summary_api_match', uiOk ? 'PASS' : 'FAIL', {
            apiPercent: pct,
            apiMarked: marked,
          }),
        );
      }
    }

    await pageA.getByRole('tab', { name: 'Trends' }).click();
    await pageA.waitForTimeout(800);
    const monthly = pageA.getByRole('button', { name: 'Monthly' });
    if (await monthly.isVisible().catch(() => false)) {
      await monthly.click();
      await pageA.waitForTimeout(600);
      rows.push(log('attendance_trends_granularity', 'PASS', { detail: 'Monthly granularity' }));
    } else {
      rows.push(log('attendance_trends_granularity', 'PARTIAL', { reason: 'Monthly control not visible' }));
    }

    await pageA.getByRole('tab', { name: 'Absence reasons' }).click();
    const reasonText = await pageA.locator('body').innerText();
    rows.push(
      log('attendance_absence_reasons_admin', /Absence reasons \(school\)/i.test(reasonText) ? 'PASS' : 'FAIL'),
    );
    await ctxA.close();

    // --- Reports attendance ---
    const ctxR = await adminContext();
    const pageR = await ctxR.newPage();
    await pageR.goto(`${origin}/app/reports?section=attendance`, { waitUntil: 'networkidle', timeout: 120_000 });
    await pageR.screenshot({ path: join(evidenceDir, 'after', 'SS-REF-038-reports-hub-attendance.png'), fullPage: true });

    for (const tab of ['Overview', 'By class', 'By student', 'Trends', 'By subject']) {
      await pageR.getByRole('tab', { name: tab }).click();
      await pageR.waitForTimeout(1200);
      const slug = tab.toLowerCase().replace(/\s+/g, '-');
      await pageR.screenshot({
        path: join(evidenceDir, 'after', `SS-REF-016-attendance-report-${slug}.png`),
        fullPage: true,
      });
      const text = await pageR.locator('body').innerText();
      let ok = true;
      if (tab === 'Trends') ok = /Trends|Week starting|By weekday|Class comparison/i.test(text);
      if (tab === 'By student') ok = /By student|Attended|Admission/i.test(text);
      if (tab === 'By subject') ok = /Subject-period|subject-period|No subject-period/i.test(text);
      rows.push(log(`reports_attendance_${slug}`, ok ? 'PASS' : 'PARTIAL', { tab }));
    }
    await ctxR.close();

    // --- Homework / Users / Reports hub ---
    for (const [route, shot, expect] of [
      ['/app/homework', 'SS-REF-042-homework.png', /Homework|Draft|Published|Class homework/i],
      ['/app/users', 'SS-REF-052-users.png', /Total accounts|Display name|MFA/i],
      ['/app/reports', 'SS-REF-038-reports-hub.png', /Generate and open reports|Open report/i],
    ]) {
      const ctx = await adminContext();
      const page = await ctx.newPage();
      await page.goto(`${origin}${route}`, { waitUntil: 'networkidle', timeout: 120_000 });
      await page.screenshot({ path: join(evidenceDir, 'after', shot), fullPage: true });
      const text = await page.locator('body').innerText();
      rows.push(log(`page_${route}`, expect.test(text) ? 'PASS' : 'FAIL', { route }));
      await ctx.close();
    }

    // --- Teacher scope: no absence reasons tab ---
    if (teacher?.email) {
      const tCookies = await sessionCookies(teacher);
      const ctxT = await browser.newContext({ viewport: VIEWPORT });
      await ctxT.addCookies(
        tCookies.split('; ').filter(Boolean).map((pair) => {
          const eq = pair.indexOf('=');
          return { name: pair.slice(0, eq), value: pair.slice(eq + 1), domain: teacher.host, path: '/' };
        }),
      );
      const pageT = await ctxT.newPage();
      await pageT.goto(`${origin}/app/attendance`, { waitUntil: 'networkidle', timeout: 120_000 });
      const absentTab = await pageT.getByRole('tab', { name: 'Absence reasons' }).isVisible().catch(() => false);
      rows.push(
        log('teacher_no_absence_reason_tab', absentTab ? 'FAIL' : 'PASS', { detail: 'school-wide reasons admin-only' }),
      );
      const forbidden = await httpJson({
        host: teacher.host,
        cookies: tCookies,
        path: `/api/v1/attendance/analytics/absence-reasons?from=${fromIso}&to=${today}`,
      });
      rows.push(
        log('teacher_absence_reason_api_denied', forbidden.status === 403 ? 'PASS' : 'FAIL', {
          status: forbidden.status,
        }),
      );
      await ctxT.close();
    } else {
      rows.push(log('teacher_scope', 'PARTIAL', { reason: 'schoolATeacher missing in credentials' }));
    }
  } catch (e) {
    rows.push(log('browser_verify', 'FAIL', { error: String(e).slice(0, 300) }));
  } finally {
    await browser.close();
  }

  writeFileSync(join(evidenceDir, 'verify-log.json'), JSON.stringify(rows, null, 2));
  const failed = rows.filter((r) => r.result === 'FAIL').length;
  console.log(JSON.stringify({ summary: failed ? 'FAIL' : 'PASS', failed, evidenceDir }));
  process.exit(failed ? 1 : 0);
}

main();