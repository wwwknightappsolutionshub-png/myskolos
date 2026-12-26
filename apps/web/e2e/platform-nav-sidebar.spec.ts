/**
 * Platform sidebar layout — labels must not overflow the aside (enterprise anti-overlap).
 * Target A synthetic credentials via platform-helpers.
 */
import { test, expect } from '@playwright/test';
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

test('platform nav labels stay inside the aside width expanded and collapsed', async ({ page }) => {
  const admin = await seedPlatformAdminWithMfa(
    playwrightHarnessPlatformCreds(),
    `pw.nav.${Date.now()}@local-accept.test`,
    'Pw-NavSidebar-9xK2mQp!7',
  );
  await loginPlatformViaUi(page, admin);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${origin()}/platform`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.ms-shell--platform-enterprise')).toBeVisible();

  const assertNoHorizontalOverflow = async () => {
    const aside = page.locator('aside.ms-plat-nav-aside');
    await expect(aside).toBeVisible();
    const asideBox = await aside.boundingBox();
    expect(asideBox).toBeTruthy();
    const labels = page.locator('aside.ms-plat-nav-aside .ms-nav-label');
    const count = await labels.count();
    for (let i = 0; i < count; i += 1) {
      const box = await labels.nth(i).boundingBox();
      if (!box) continue;
      expect(box.x + box.width).toBeLessThanOrEqual((asideBox!.x + asideBox!.width) + 1);
    }
  };

  await assertNoHorizontalOverflow();

  const collapse = page.locator('.ms-plat-nav-collapse');
  if (await collapse.isVisible()) {
    await collapse.click();
    await page.waitForTimeout(300);
    await assertNoHorizontalOverflow();
    await collapse.click();
  }
});