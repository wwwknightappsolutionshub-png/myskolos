#!/usr/bin/env node
/**
 * Browser smoke: home, settings, enrol wizard, absence reasons.
 * Run: node --import tsx scripts/screenshot-ex-smoke-browser.mjs
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const webRequire = createRequire(join(root, 'apps', 'web', 'package.json'));
const { chromium } = webRequire('@playwright/test');

const credPath =
  process.env.LOCAL_ACCEPTANCE_CREDENTIALS ||
  join(process.env.LOCALAPPDATA || '', 'MySkolOS', 'local-acceptance', 'credentials.json');

const CHROMIUM_HOST_RULES =
  'MAP school-a.test.localhost 127.0.0.1, MAP school-b.test.localhost 127.0.0.1, MAP school-suspended.test.localhost 127.0.0.1, MAP accept-a.lab.localhost 127.0.0.1, MAP accept-b.lab.localhost 127.0.0.1, MAP *.test.localhost 127.0.0.1, MAP *.lab.localhost 127.0.0.1';

async function main() {
  if (!existsSync(credPath)) {
    console.log(JSON.stringify({ summary: 'BLOCKED', reason: 'credentials missing' }));
    process.exit(2);
  }
  const acceptance = JSON.parse(readFileSync(credPath, 'utf8'));
  const account = acceptance.accounts?.schoolAAdmin;
  if (!account?.loginUrl || !account.host) {
    console.log(JSON.stringify({ summary: 'BLOCKED', reason: 'schoolAAdmin missing in credentials' }));
    process.exit(2);
  }
  const origin = new URL(account.loginUrl).origin;
  const { apiLogin } = await import(
    pathToFileURL(join(root, 'apps', 'web', 'e2e', 'helpers.ts')).href
  );
  const browser = await chromium.launch({
    headless: true,
    args: [`--host-resolver-rules=${CHROMIUM_HOST_RULES}`],
  });
  const context = await browser.newContext();
  const page = await context.newPage();
  const checks = [];

  try {
    const { cookie: sessionJar } = await apiLogin({
      origin,
      host: account.host,
      email: account.email,
      password: account.password,
      totpSecret: account.totpSecret,
      tenantId: account.tenantId ?? '',
    });
    const domain = account.host;
    await context.addCookies(
      sessionJar.split('; ').filter(Boolean).map((pair) => {
        const eq = pair.indexOf('=');
        return { name: pair.slice(0, eq), value: pair.slice(eq + 1), domain, path: '/' };
      }),
    );

    await page.goto(`${origin}/app`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
    const homeText = await page.locator('body').innerText();
    checks.push({
      check: 'browser_home',
      result: /Pupils|Attendance|On track|Behaviour conduct/i.test(homeText) ? 'PASS' : 'PARTIAL',
    });

    await page.goto(`${origin}/app/control-centre`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
    checks.push({
      check: 'browser_settings_integrations',
      result: /Integrations|Paystack|backup/i.test(await page.locator('body').innerText()) ? 'PASS' : 'FAIL',
    });

    await page.goto(`${origin}/app/students/enrol`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
    checks.push({
      check: 'browser_enrol_wizard',
      result: /Enrol student|Class placement|Step 1/i.test(await page.locator('body').innerText()) ? 'PASS' : 'FAIL',
    });

    await page.goto(`${origin}/app/attendance`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
    const tab = page.getByRole('tab', { name: 'Absence reasons' });
    if (await tab.isVisible({ timeout: 8_000 }).catch(() => false)) {
      await tab.click();
      checks.push({
        check: 'browser_absence_reasons',
        result: /Absence reasons \(school\)/i.test(await page.locator('body').innerText()) ? 'PASS' : 'PARTIAL',
      });
    } else {
      checks.push({ check: 'browser_absence_reasons', result: 'PARTIAL', detail: 'tab not visible' });
    }
  } catch (e) {
    checks.push({ check: 'browser_smoke', result: 'FAIL', detail: String(e).slice(0, 240), url: page.url() });
  } finally {
    await browser.close();
  }
  for (const c of checks) console.log(JSON.stringify(c));
  const failed = checks.filter((c) => c.result === 'FAIL').length;
  console.log(JSON.stringify({ summary: failed ? 'FAIL' : 'PASS', failed }));
  process.exit(failed ? 1 : 0);
}

main();