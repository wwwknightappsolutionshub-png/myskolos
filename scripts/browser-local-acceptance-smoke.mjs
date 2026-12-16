#!/usr/bin/env node
/** Headless browser MFA smoke for local acceptance (no secret printing). */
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

function totp(secret) {
  return new TOTP({
    secret: Secret.fromBase32(secret),
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
  }).generate();
}

async function main() {
  if (!existsSync(credPath)) {
    console.log(JSON.stringify({ summary: 'BLOCKED', reason: 'credentials missing', credPath }));
    process.exit(2);
  }
  const creds = JSON.parse(readFileSync(credPath, 'utf8'));
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const checks = [];

  try {
    const a = creds.accounts.schoolAAdmin;
    await page.goto(`${a.loginUrl}?next=${encodeURIComponent('/app/setup')}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
    // pressSequentially keeps React controlled inputs in sync (fill can race).
    await page.getByLabel('Email').click();
    await page.getByLabel('Email').pressSequentially(a.email, { delay: 5 });
    await page.getByLabel('Password').click();
    await page.getByLabel('Password').pressSequentially(a.password, { delay: 5 });
    const loginWait = page.waitForResponse(
      (r) => r.url().includes('/api/v1/auth/session') && r.request().method() === 'POST',
      { timeout: 45_000 },
    );
    await page.getByRole('button', { name: /Continue|Sign in/ }).click();
    const loginRes = await loginWait;
    if (loginRes.status() !== 200) {
      throw new Error(`login HTTP ${loginRes.status()} ${(await loginRes.text()).slice(0, 120)}`);
    }
    await page.getByLabel('Authenticator code').waitFor({ timeout: 45_000 });
    await page.getByLabel('Authenticator code').pressSequentially(totp(a.totpSecret), { delay: 5 });
    await page.getByRole('button', { name: 'Verify' }).click();
    await page.getByRole('heading', { name: 'School setup' }).waitFor({ timeout: 45_000 });
    checks.push({ check: 'browser_school_a_admin_login_mfa_setup', result: 'PASS' });
  } catch (e) {
    const errText = await page
      .locator('[role="alert"], body')
      .first()
      .innerText()
      .catch(() => '');
    checks.push({
      check: 'browser_school_a_admin_login_mfa_setup',
      result: 'FAIL',
      detail: String(e instanceof Error ? e.message : e).slice(0, 200),
      pageHint: errText.replace(/\s+/g, ' ').slice(0, 160),
      url: page.url(),
    });
  }

  try {
    const p = creds.accounts.platformAdmin;
    await page.context().clearCookies();
    await page.goto(creds.frontendUrls.platform, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.getByLabel('Email').click();
    await page.getByLabel('Email').pressSequentially(p.email, { delay: 5 });
    await page.getByLabel('Password').click();
    await page.getByLabel('Password').pressSequentially(p.password, { delay: 5 });
    const loginWait = page.waitForResponse(
      (r) => r.url().includes('/platform/auth/session') && r.request().method() === 'POST',
      { timeout: 45_000 },
    );
    await page.getByRole('button', { name: 'Sign in' }).click();
    const loginRes = await loginWait;
    if (loginRes.status() !== 200) {
      throw new Error(`platform login HTTP ${loginRes.status()} ${(await loginRes.text()).slice(0, 120)}`);
    }
    await page.getByLabel('Authenticator code').waitFor({ timeout: 45_000 });
    await page.getByLabel('Authenticator code').pressSequentially(totp(p.totpSecret), { delay: 5 });
    await page.getByRole('button', { name: 'Verify' }).click();
    await page.waitForURL((url) => url.pathname.startsWith('/platform') && !url.pathname.includes('/engine/welcome'), {
      timeout: 45_000,
    });
    checks.push({
      check: 'browser_platform_admin_login_mfa',
      result: 'PASS',
      path: new URL(page.url()).pathname,
    });
  } catch (e) {
    checks.push({
      check: 'browser_platform_admin_login_mfa',
      result: 'FAIL',
      detail: String(e instanceof Error ? e.message : e).slice(0, 200),
      url: page.url(),
    });
  }

  await browser.close();
  const summary = checks.every((c) => c.result === 'PASS') ? 'PASS' : 'FAIL';
  console.log(JSON.stringify({ summary, checks }));
  process.exit(summary === 'PASS' ? 0 : 1);
}

main().catch((err) => {
  console.log(
    JSON.stringify({ summary: 'FAIL', error: err instanceof Error ? err.message : String(err) }),
  );
  process.exit(1);
});
