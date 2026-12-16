#!/usr/bin/env node
/** Authenticated smoke: all 18 Control Centre surfaces render (Target A). No secrets printed. */
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const webRequire = createRequire(join(root, 'apps', 'web', 'package.json'));
const { chromium } = webRequire('@playwright/test');
const { Secret, TOTP } = webRequire('otpauth');

const credPath =
  process.env.LOCAL_ACCEPTANCE_CREDENTIALS ||
  join(process.env.LOCALAPPDATA || '', 'MySkolOS', 'local-acceptance', 'credentials.json');

const ROUTES = [
  ['/platform', /Overview/i],
  ['/platform/schools', /Schools/i],
  ['/platform/users', /Platform Users/i],
  ['/platform/support-grants', /Support Access|Support grants|Break-glass/i],
  ['/platform/analytics', /Analytics|User Monitor/i],
  ['/platform/security-audit', /Security/i],
  ['/platform/services', /Modules|Platform Services/i],
  ['/platform/backup', /Backup/i],
  ['/platform/data-lifecycle', /Data Lifecycle/i],
  ['/platform/privacy', /Privacy/i],
  ['/platform/billing', /Plans|Billing|Entitlements/i],
  ['/platform/configuration', /Configuration/i],
  ['/platform/operations', /Operations/i],
  ['/platform/releases', /Releases/i],
  ['/platform/reports', /Reports/i],
  ['/platform/readiness', /TODO|Readiness/i],
  ['/platform/docs', /Documentation/i],
  ['/platform/account', /My Account/i],
];

function totp(secret) {
  return new TOTP({
    secret: Secret.fromBase32(secret),
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
  }).generate();
}

async function waitTotpBoundary() {
  const remaining = TOTP.remaining({ period: 30 });
  await new Promise((r) => setTimeout(r, remaining + 50));
}

async function main() {
  if (!existsSync(credPath)) {
    console.log(JSON.stringify({ summary: 'BLOCKED', reason: 'credentials missing' }));
    process.exit(2);
  }
  const creds = JSON.parse(readFileSync(credPath, 'utf8'));
  const p = creds.accounts.platformAdmin;
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const checks = [];

  try {
    await page.goto(creds.frontendUrls.platform, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.getByLabel('Email').pressSequentially(p.email, { delay: 4 });
    await page.getByLabel('Password').pressSequentially(p.password, { delay: 4 });
    const loginWait = page.waitForResponse(
      (r) => r.url().includes('/platform/auth/session') && r.request().method() === 'POST',
      { timeout: 45_000 },
    );
    await page.getByRole('button', { name: 'Sign in' }).click();
    await loginWait;
    await page.getByLabel('Authenticator code').waitFor({ timeout: 45_000 });
    await waitTotpBoundary();
    await page.getByLabel('Authenticator code').pressSequentially(totp(p.totpSecret), { delay: 4 });
    await page.getByRole('button', { name: 'Verify' }).click();
    await page.waitForURL((url) => url.pathname.startsWith('/platform') && !url.pathname.includes('/welcome'), {
      timeout: 45_000,
    });
    checks.push({ check: 'platform_login', result: 'PASS' });
  } catch (e) {
    checks.push({
      check: 'platform_login',
      result: 'FAIL',
      detail: String(e instanceof Error ? e.message : e).slice(0, 200),
    });
    await browser.close();
    console.log(JSON.stringify({ summary: 'FAIL', checks }));
    process.exit(1);
  }

  for (const [path, heading] of ROUTES) {
    try {
      await page.goto(`http://127.0.0.1:3000${path}`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
      });
      await page.waitForURL((url) => !url.pathname.includes('/engine/welcome'), { timeout: 20_000 });
      await page.getByRole('heading', { name: heading }).first().waitFor({ timeout: 30_000 });
      const navCount = await page.locator('.ms-plat-nav-group').count();
      if (navCount < 18) throw new Error(`expected 18 nav groups, got ${navCount}`);
      checks.push({ check: `render:${path}`, result: 'PASS', navGroups: navCount });
    } catch (e) {
      checks.push({
        check: `render:${path}`,
        result: 'FAIL',
        detail: String(e instanceof Error ? e.message : e).slice(0, 220),
        url: page.url(),
      });
    }
  }

  await browser.close();
  const summary = checks.every((c) => c.result === 'PASS') ? 'PASS' : 'FAIL';
  console.log(JSON.stringify({ summary, checks }));
  process.exit(summary === 'PASS' ? 0 : 1);
}

main().catch((err) => {
  console.log(JSON.stringify({ summary: 'FAIL', error: String(err) }));
  process.exit(1);
});
