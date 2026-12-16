/**
 * Platform Owner infrastructure page. Synthetic settings only.
 * A saved value is not a live connection, and the alert test does not claim delivery.
 */
import { test, expect } from '@playwright/test';
import { loadCreds, loginViaUi } from './helpers';
import {
  loginPlatformViaUi,
  playwrightHarnessPlatformCreds,
  seedPlatformAdminWithMfa,
} from './platform-helpers';

test.describe.configure({ mode: 'serial' });

function origin(): string {
  const webPort = process.env.PLAYWRIGHT_WEB_PORT;
  if (!webPort) throw new Error('PLAYWRIGHT_WEB_PORT is required');
  return `http://localhost:${webPort}`;
}

test('owner saves, refreshes, rejects, rolls back, and does not see a secret', async ({ page, browser }) => {
  const admin = await seedPlatformAdminWithMfa(
    playwrightHarnessPlatformCreds(),
    `pw.infra.${Date.now()}@local-accept.test`,
    'Pw-Infra-9xK2mQp!7',
  );
  await loginPlatformViaUi(page, admin);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${origin()}/platform/infrastructure`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Infrastructure' })).toBeVisible();

  const hosting = page.locator('form', { has: page.getByRole('heading', { name: 'Hosting' }) });
  await hosting.getByLabel('Provider').fill('Contabo');
  await hosting.getByLabel('Region').fill('UK');
  await hosting.getByRole('button', { name: 'Save' }).click();
  await expect(hosting.getByText(/Status: saved/)).toBeVisible();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByText('provider=Contabo')).toBeVisible();

  const domain = page.locator('form', { has: page.getByRole('heading', { name: 'Domain' }) });
  await domain.getByLabel('Primary domain').fill('not a domain');
  await domain.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(/Primary domain must be a hostname/)).toBeVisible();
  await expect(page.getByText('provider=Contabo')).toBeVisible();

  const secret = `dest-secret-${Date.now()}`;
  const backup = page.locator('form', { has: page.getByRole('heading', { name: 'Backup destination' }) });
  await backup.getByLabel(/Mode/).fill('https');
  await backup.getByLabel(/endpoint/i).fill('https://backup.example.test/bucket');
  await backup.getByLabel(/Retention/).fill('30');
  await backup.getByLabel(/secret/i).fill(secret);
  const posted = page.waitForResponse(
    (res) => res.url().includes('/infrastructure/backup_destination') && res.request().method() === 'POST',
  );
  await backup.getByRole('button', { name: 'Save' }).click();
  const body = await (await posted).text();
  expect(body).not.toContain(secret);
  await expect(page.getByText('A secret is stored and is not shown.')).toBeVisible();

  await hosting.getByRole('button', { name: 'Check' }).click();
  await expect(hosting.getByText(/awaiting_external/)).toBeVisible();

  await hosting.getByLabel('Provider').fill('Other');
  await hosting.getByLabel('Region').fill('UK');
  await hosting.getByRole('button', { name: 'Save' }).click();
  await expect(hosting.getByText('provider=Other')).toBeVisible();
  await hosting.getByRole('button', { name: 'Roll back' }).click();
  await expect(hosting.getByText('provider=Contabo')).toBeVisible();

  await page.getByRole('button', { name: 'Test alert delivery' }).click();
  await expect(page.getByText('No external notification was sent.')).toBeVisible();

  const anon = await browser.newPage();
  await anon.goto(`${origin()}/platform/infrastructure`, { waitUntil: 'domcontentloaded' });
  await expect(anon).toHaveURL(/\/platform\/welcome/);
  await expect(anon.getByRole('button', { name: 'Save' })).toHaveCount(0);
  await anon.close();

  const schools = loadCreds();
  const school = await browser.newPage();
  await loginViaUi(school, schools.schools.a, { next: '/app/setup', heading: 'School setup' });
  await school.goto(`${schools.schools.a.origin}/platform/infrastructure`, { waitUntil: 'domcontentloaded' });
  await expect(school).toHaveURL(/\/platform\/welcome/);
  await expect(school.getByRole('heading', { name: 'Infrastructure' })).toHaveCount(0);
  await school.close();
});
