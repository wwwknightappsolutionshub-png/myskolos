import { expect, test } from '@playwright/test';
import { playwrightLoopbackOrigin } from './helpers';

const BASE = playwrightLoopbackOrigin();
const DELAY_MS = 3000;

/** Playwright sets navigator.webdriver; production users do not see that gate. */
async function allowInstallPromptInTest(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => false, configurable: true });
  });
}

async function dispatchDeferredInstallPrompt(page: import('@playwright/test').Page) {
  await page.evaluate(() => {
    const event = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
    };
    let prompted = false;
    event.prompt = async () => {
      prompted = true;
      (window as unknown as { __pwaInstallPrompted?: boolean }).__pwaInstallPrompted = true;
    };
    event.userChoice = Promise.resolve({ outcome: 'accepted' });
    window.dispatchEvent(event);
  });
}

test.describe('PWA install prompt', () => {
  test('does not auto-open under Playwright webdriver on marketing home', async ({ page }) => {
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(DELAY_MS + 800);
    await expect(page.getByRole('dialog', { name: /Install MySkolOS/i })).toHaveCount(0);
  });

  test('marketing home shows dialog after delay when install event is available', async ({ page }) => {
    await allowInstallPromptInTest(page);
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await dispatchDeferredInstallPrompt(page);
    await expect(page.getByRole('dialog', { name: /Install MySkolOS/i })).toBeVisible({
      timeout: DELAY_MS + 5000,
    });
    await expect(page.getByText(/public site/i)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Not now' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Install now' })).toBeVisible();
  });

  test('Install now calls deferred prompt() and closes on accept', async ({ page }) => {
    await allowInstallPromptInTest(page);
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await dispatchDeferredInstallPrompt(page);
    const dialog = page.getByRole('dialog', { name: /Install MySkolOS/i });
    await expect(dialog).toBeVisible({ timeout: DELAY_MS + 5000 });
    await page.getByRole('button', { name: 'Install now' }).click();
    await expect
      .poll(async () =>
        page.evaluate(() => (window as unknown as { __pwaInstallPrompted?: boolean }).__pwaInstallPrompted),
      )
      .toBe(true);
    await expect(dialog).toHaveCount(0);
  });

  test('Not now dismisses for the session', async ({ page }) => {
    await allowInstallPromptInTest(page);
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await dispatchDeferredInstallPrompt(page);
    await expect(page.getByRole('dialog', { name: /Install MySkolOS/i })).toBeVisible({
      timeout: DELAY_MS + 5000,
    });
    await page.getByRole('button', { name: 'Not now' }).click();
    await expect(page.getByRole('dialog', { name: /Install MySkolOS/i })).toHaveCount(0);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await dispatchDeferredInstallPrompt(page);
    await page.waitForTimeout(DELAY_MS + 800);
    await expect(page.getByRole('dialog', { name: /Install MySkolOS/i })).toHaveCount(0);
  });

  test('does not open on deep /app routes', async ({ page }) => {
    await allowInstallPromptInTest(page);
    await page.goto(`${BASE}/app/fees`, { waitUntil: 'domcontentloaded' });
    await dispatchDeferredInstallPrompt(page);
    await page.waitForTimeout(DELAY_MS + 800);
    await expect(page.getByRole('dialog', { name: /Install MySkolOS/i })).toHaveCount(0);
  });
});