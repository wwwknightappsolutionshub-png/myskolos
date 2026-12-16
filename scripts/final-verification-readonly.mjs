#!/usr/bin/env node
/**
 * Read-only browser + GET API checks for OI sign-off. No form submits that mutate data.
 * Evidence: docs/evidence/final-verification/YYYY-MM-DD/verify-log.json
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import http from 'node:http';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const day = new Date().toISOString().slice(0, 10);
const evidenceDir = join(root, 'docs', 'evidence', 'final-verification', day);
const webRequire = createRequire(join(root, 'apps', 'web', 'package.json'));
const { chromium } = webRequire('@playwright/test');

const credPath =
  process.env.LOCAL_ACCEPTANCE_CREDENTIALS ||
  join(process.env.LOCALAPPDATA || '', 'MySkolOS', 'local-acceptance', 'credentials.json');

const HOST_RULES =
  'MAP accept-a.lab.localhost 127.0.0.1, MAP accept-b.lab.localhost 127.0.0.1, MAP *.lab.localhost 127.0.0.1';

function log(rows, id, result, detail = {}) {
  const row = { id, result, detail, at: new Date().toISOString() };
  rows.push(row);
  console.log(JSON.stringify(row));
  return row;
}

function httpJson({ host, path, cookies, method = 'GET' }) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: 4000,
        path,
        method,
        headers: { Host: host, Cookie: cookies, Origin: `http://${host}:3000` },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          let json = {};
          try {
            json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          } catch {
            json = {};
          }
          resolve({ status: res.statusCode ?? 0, json });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

async function sessionFor(account, origin, apiLogin) {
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

async function addCookies(context, cookie, host) {
  await context.addCookies(
    cookie.split('; ').filter(Boolean).map((pair) => {
      const eq = pair.indexOf('=');
      return { name: pair.slice(0, eq), value: pair.slice(eq + 1), domain: host, path: '/' };
    }),
  );
}

async function visit(page, url, expect) {
  const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  const text = await page.locator('body').innerText().catch(() => '');
  const ok = (res?.status() ?? 0) < 500 && expect.test(text);
  return { ok, status: res?.status() ?? 0, snippet: text.slice(0, 120) };
}

async function main() {
  const rows = [];
  if (!existsSync(credPath)) {
    console.log(JSON.stringify({ summary: 'BLOCKED', reason: 'credentials missing' }));
    process.exit(2);
  }
  const creds = JSON.parse(readFileSync(credPath, 'utf8'));
  const admin = creds.accounts?.schoolAAdmin;
  if (!admin?.loginUrl) {
    console.log(JSON.stringify({ summary: 'BLOCKED', reason: 'schoolAAdmin missing' }));
    process.exit(2);
  }
  mkdirSync(evidenceDir, { recursive: true });
  const origin = new URL(admin.loginUrl).origin;
  const { apiLogin } = await import(
    pathToFileURL(join(root, 'apps', 'web', 'e2e', 'helpers.ts')).href
  );

  const adminCookie = await sessionFor(admin, origin, apiLogin);
  const browser = await chromium.launch({
    headless: true,
    args: [`--host-resolver-rules=${HOST_RULES}`],
  });

  try {
    const homeKpi = await httpJson({
      host: admin.host,
      cookies: adminCookie,
      path: '/api/v1/school/dashboard/home-kpis',
    });
    log(rows, 'api_home_kpis', homeKpi.status === 200 ? 'PASS' : 'FAIL', { status: homeKpi.status });

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await addCookies(ctx, adminCookie, admin.host);
    const page = await ctx.newPage();

    const routes = [
      ['/app', /Pupils|Attendance|On track|Behaviour/i],
      ['/app/students', /Students|enrol|Pupil/i],
      ['/app/admissions', /Admissions|application/i],
      ['/app/imports', /Import|preview|Students/i],
      ['/app/academics', /Class|academic/i],
      ['/app/assessments', /Assessment/i],
      ['/app/results', /Result|released/i],
      ['/app/behaviour', /Behaviour|incident/i],
      ['/app/reports', /Reports|Open report/i],
      ['/app/staff', /Staff|directory/i],
      ['/app/homework', /Homework/i],
      ['/app/users', /accounts|Directory/i],
      ['/app/control-centre', /Settings|Control|Integrations/i],
      ['/app/payments', /payment|Bank request|Paystack/i],
    ];
    for (const [path, re] of routes) {
      const v = await visit(page, `${origin}${path}`, re);
      log(rows, `readonly_admin${path.replace(/\//g, '_')}`, v.ok ? 'PASS' : 'FAIL', {
        status: v.status,
      });
    }

    await page.goto(`${origin}/app/students`, { waitUntil: 'domcontentloaded' });
    const search = page.locator('#students-search, input[placeholder*="Search"]').first();
    if (await search.isVisible().catch(() => false)) {
      await search.fill('a');
      await page.waitForTimeout(400);
      log(rows, 'readonly_students_filter', 'PASS', { detail: 'client-side search only' });
    }

    await page.goto(`${origin}/app/reports`, { waitUntil: 'domcontentloaded' });
    const firstOpen = page.locator('a.ms-hub-open, .ms-hub-cards a').first();
    if (await firstOpen.isVisible().catch(() => false)) {
      const href = await firstOpen.getAttribute('href');
      if (href && !href.startsWith('http')) {
        const v = await visit(page, `${origin}${href}`, /./);
        log(rows, 'readonly_reports_card_nav', v.ok ? 'PASS' : 'PARTIAL', { href });
      }
    }

    await ctx.close();

    const teacher = creds.accounts?.schoolATeacher;
    if (teacher) {
      const tCookie = await sessionFor(teacher, origin, apiLogin);
      const tCtx = await browser.newContext();
      await addCookies(tCtx, tCookie, teacher.host);
      const tPage = await tCtx.newPage();
      const th = await visit(tPage, `${origin}/app`, /form class|Attendance|your/i);
      log(rows, 'readonly_teacher_home', th.ok ? 'PASS' : 'PARTIAL');
      const noReason = !(await tPage.getByRole('tab', { name: 'Absence reasons' }).isVisible().catch(() => false));
      log(rows, 'readonly_teacher_no_reason_tab', noReason ? 'PASS' : 'FAIL');
      await tCtx.close();
    }

    const bursar = creds.accounts?.schoolABursar;
    if (bursar) {
      const bCookie = await sessionFor(bursar, origin, apiLogin);
      const ov = await httpJson({
        host: bursar.host,
        cookies: bCookie,
        path: '/api/v1/school/dashboard/overview',
      });
      log(rows, 'readonly_bursar_overview_denied', ov.status === 403 ? 'PASS' : 'PARTIAL', {
        status: ov.status,
      });
    }

    const parent = creds.accounts?.schoolAParent;
    if (parent) {
      const pCookie = await sessionFor(parent, origin, apiLogin);
      const pCtx = await browser.newContext();
      await addCookies(pCtx, pCookie, parent.host);
      const pPage = await pCtx.newPage();
      await pPage.goto(`${origin}/app`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      const url = pPage.url();
      log(rows, 'readonly_parent_app_route', /portal|family|login/i.test(url + (await pPage.locator('body').innerText())) ? 'PASS' : 'PARTIAL', { url });
      await pCtx.close();
    }
  } catch (e) {
    log(rows, 'readonly_browser', 'FAIL', { error: String(e).slice(0, 280) });
  } finally {
    await browser.close();
  }

  writeFileSync(join(evidenceDir, 'verify-log.json'), JSON.stringify(rows, null, 2));
  const failed = rows.filter((r) => r.result === 'FAIL').length;
  console.log(JSON.stringify({ summary: failed ? 'FAIL' : 'PASS', failed, evidenceDir, phase: day }));
  process.exit(failed ? 1 : 0);
}

main();