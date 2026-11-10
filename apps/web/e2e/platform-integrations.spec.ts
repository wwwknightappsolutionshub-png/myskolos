/**
 * Platform Provider Integration Management Centre.
 * Synthetic samples only. A local test must not be reported as a live provider.
 */
import { test, expect, type Page } from '@playwright/test';
import { loginViaUi, loadCreds } from './helpers';
import {
  loginPlatformViaUi,
  playwrightHarnessPlatformCreds,
  seedPlatformAdminWithMfa,
} from './platform-helpers';

test.describe.configure({ mode: 'serial' });

const PASSWORD = 'Pw-Integrations-9xK2mQp!7';

function origin(): string {
  const webPort = process.env.PLAYWRIGHT_WEB_PORT;
  if (!webPort) throw new Error('PLAYWRIGHT_WEB_PORT is required');
  return `http://localhost:${webPort}`;
}

async function openSample(page: Page, tab: string, sampleName: string): Promise<void> {
  const kind = { Email: 'email', SMS: 'sms', WhatsApp: 'whatsapp', 'Web Push': 'web_push' }[tab];
  if (!kind) throw new Error(`Unknown integrations tab: ${tab}`);
  const configuration = page.getByLabel('Configuration', { exact: true });
  const option = configuration.locator('option', { hasText: sampleName });
  const tabButton = page.getByRole('button', { name: tab, exact: true });
  await expect(tabButton).toBeVisible();
  // The page loads Email on its own. Clicking Email again does not change kind and does not fetch.
  if ((await option.count()) === 0) {
    const alreadySelected = await tabButton.evaluate((el) => el.classList.contains('ms-led-primary'));
    const loaded = page.waitForResponse(
      (res) =>
        res.request().method() === 'GET' &&
        res.url().includes(`/api/v1/platform/integrations?kind=${kind}`),
      { timeout: 30_000 },
    );
    if (alreadySelected) {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('heading', { name: 'Integrations & Providers' })).toBeVisible();
      // Reload always starts on Email. A different tab still has to be chosen once to request that kind.
      if (kind !== 'email') {
        await page.getByRole('button', { name: tab, exact: true }).click();
      }
    } else {
      await tabButton.click();
    }
    const response = await loaded;
    if (!response.ok()) {
      throw new Error(
        `Integrations list GET /api/v1/platform/integrations?kind=${kind} returned HTTP ${response.status()}.`,
      );
    }
  }
  await expect(
    option,
    `Sample option "${sampleName}" was not rendered after the integrations list GET for ${kind}.`,
  ).toBeAttached({ timeout: 30_000 });
  await configuration.selectOption({ label: `${sampleName} (sample)` });
  await expect(page.getByLabel('Display name')).toHaveValue(sampleName);
  await expect(page.getByText('Connected and active')).toHaveCount(0);
}

async function saveSample(page: Page, tab: string, sampleName: string): Promise<void> {
  await page.getByRole('button', { name: 'Save configuration' }).click();
  await expect(page.getByText(/Secret values are not shown again/)).toBeVisible();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Integrations & Providers' })).toBeVisible();
  await expect(page.getByLabel('Configuration', { exact: true }).locator('option').first()).toBeAttached({
    timeout: 30_000,
  });
  await openSample(page, tab, sampleName);
}

test.describe('Integrations & Providers', () => {
  test('owner edits email, SMS, WhatsApp, and Web Push, including a phone-width save', async ({ page }) => {
    // Passed in 1.8 minutes. Three minutes is enough; four let a later failure sit.
    test.setTimeout(180_000);
    const creds = playwrightHarnessPlatformCreds();
    const admin = await seedPlatformAdminWithMfa(
      creds,
      `pw.integrations.ui.${Date.now()}@local-accept.test`,
      PASSWORD,
    );
    await loginPlatformViaUi(page, admin);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${origin()}/platform/integrations`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Integrations & Providers' })).toBeVisible();

    const channels: Array<{ tab: string; sample: string }> = [
      { tab: 'Email', sample: 'SAMPLE — Email Provider Configuration' },
      { tab: 'SMS', sample: 'SAMPLE — SMS Provider Configuration' },
      { tab: 'WhatsApp', sample: 'SAMPLE — WhatsApp Provider Configuration' },
      { tab: 'Web Push', sample: 'SAMPLE — Web Push Configuration' },
    ];
    for (const channel of channels) {
      await openSample(page, channel.tab, channel.sample);
      await expect(page.getByText(/not a live provider|Sample configuration/i).first()).toBeVisible();
      const notes = page.getByLabel('Internal notes');
      const original = await notes.inputValue();
      const marker = `QA ${channel.tab} ${Date.now()}`;
      await notes.fill(marker);
      await saveSample(page, channel.tab, channel.sample);
      await expect(page.getByLabel('Internal notes')).toHaveValue(marker);
      await page.getByLabel('Internal notes').fill(original);
      await saveSample(page, channel.tab, channel.sample);
      await expect(page.getByLabel('Internal notes')).toHaveValue(original);
      const body = await page.locator('body').innerText();
      expect(body).not.toMatch(/test:synthetic|APP_ENCRYPTION_KEY|BEGIN PRIVATE KEY/i);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await openSample(page, 'SMS', 'SAMPLE — SMS Provider Configuration');
    const notes = page.getByLabel('Internal notes');
    const original = await notes.inputValue();
    await notes.fill('QA phone save');
    await page.getByRole('button', { name: 'Save configuration' }).click();
    await expect(page.getByText(/Secret values are not shown again/)).toBeVisible();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Integrations & Providers' })).toBeVisible();
    await expect(page.getByLabel('Configuration', { exact: true }).locator('option').first()).toBeAttached({
      timeout: 30_000,
    });
    await openSample(page, 'SMS', 'SAMPLE — SMS Provider Configuration');
    await expect(page.getByLabel('Internal notes')).toHaveValue('QA phone save');
    await page.getByLabel('Internal notes').fill(original);
    await page.getByRole('button', { name: 'Save configuration' }).click();
    await expect(page.getByText(/Secret values are not shown again/)).toBeVisible();

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${origin()}/platform/messaging`, { waitUntil: 'domcontentloaded' });
    const schoolRow = page.getByRole('row', { name: /Browser School A/ });
    await expect(schoolRow).toBeVisible({ timeout: 30_000 });
    const emailBox = schoolRow.getByRole('checkbox').first();
    const wasChecked = await emailBox.isChecked();
    if (wasChecked) {
      const savedOff = page.waitForResponse(
        (res) => res.url().includes('/platform/messaging-tenants/') && res.request().method() === 'POST',
      );
      await emailBox.click();
      expect((await savedOff).ok()).toBeTruthy();
      await expect(emailBox).not.toBeChecked();
      const savedOn = page.waitForResponse(
        (res) => res.url().includes('/platform/messaging-tenants/') && res.request().method() === 'POST',
      );
      await emailBox.click();
      expect((await savedOn).ok()).toBeTruthy();
      await expect(emailBox).toBeChecked();
    }
  });

  test('school activation, WhatsApp pending number, and no central credentials', async ({ browser }) => {
    const schools = loadCreds();
    const number = `+2348099${String(Date.now()).slice(-6)}`;
    const schoolA = await browser.newContext();
    const pageA = await schoolA.newPage();
    await pageA.setViewportSize({ width: 1280, height: 800 });
    await loginViaUi(pageA, schools.schools.a, {
      next: '/app/control-centre/notifications',
      heading: 'Notifications',
    });
    await expect(pageA.getByText(/Credential reference|VAPID private/i)).toHaveCount(0);
    if ((await pageA.getByText('Email: Disabled by platform owner for this school').count()) === 0) {
      await expect(pageA.getByText(/Email:/)).toBeVisible();
    }

    const emailSwitch = pageA.getByRole('switch', { name: 'Email' });
    const emailWasOn = (await emailSwitch.getAttribute('aria-checked')) === 'true';
    if (emailWasOn) await emailSwitch.click();
    await pageA.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(pageA.getByText('Email: Disabled by school')).toBeVisible({ timeout: 20_000 });
    if (emailWasOn) {
      await emailSwitch.click();
      await pageA.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(pageA.getByText('Email: Disabled by school')).toHaveCount(0);
    }

    await expect(pageA.getByLabel('School WhatsApp number')).toHaveValue('');
    await pageA.getByLabel('School WhatsApp number').fill(number);
    await pageA.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(pageA.getByText(/pending until a named provider verifies it/i)).toBeVisible();
    await expect(pageA.getByText('WhatsApp: Platform unavailable')).toBeVisible();
    await pageA.reload({ waitUntil: 'domcontentloaded' });
    await expect(pageA.getByText('WhatsApp: Platform unavailable')).toBeVisible({ timeout: 20_000 });
    await expect(pageA.getByRole('button', { name: /mark.*verified/i })).toHaveCount(0);
    await expect(pageA.getByText('Connected and active')).toHaveCount(0);
    await expect(pageA.getByText('Pending provider verification')).toHaveCount(0);

    const schoolB = await browser.newContext();
    const pageB = await schoolB.newPage();
    await pageB.setViewportSize({ width: 390, height: 844 });
    await loginViaUi(pageB, schools.schools.b, {
      next: '/app/control-centre/notifications',
      heading: 'Notifications',
    });
    await pageB.getByLabel('School WhatsApp number').fill(number);
    await pageB.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(pageB.getByText(/already registered to another school/i)).toBeVisible();

    const teacher = await browser.newContext();
    const teacherPage = await teacher.newPage();
    await loginViaUi(teacherPage, schools.schools.aTeacher, {
      next: '/app/account',
      heading: 'My account & security',
    });
    await teacherPage.goto(`${schools.schools.a.origin}/app/control-centre/notifications`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(teacherPage.getByText('school_admin is required to open Control Centre.')).toBeVisible();
    await schoolA.close();
    await schoolB.close();
    await teacher.close();
  });

  test('simulated WhatsApp test is not shown as connected', async ({ page }) => {
    const creds = playwrightHarnessPlatformCreds();
    const admin = await seedPlatformAdminWithMfa(
      creds,
      `pw.integrations.sim.${Date.now()}@local-accept.test`,
      PASSWORD,
    );
    await loginPlatformViaUi(page, admin);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${origin()}/platform/integrations`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Integrations & Providers' })).toBeVisible();
    await openSample(page, 'WhatsApp', 'SAMPLE — WhatsApp Provider Configuration');
    await page.getByRole('button', { name: 'Run local test' }).click();
    await expect(page.getByText(/not a live connection/i).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Connected and active')).toHaveCount(0);
    const body = await page.locator('body').innerText();
    expect(body).not.toMatch(/test:synthetic|BEGIN PRIVATE KEY/i);
  });
});
