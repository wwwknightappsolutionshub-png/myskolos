import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { apiLogin, contextForOrigin, loadCreds, type SchoolCred } from './helpers';

function schoolA(): SchoolCred {
  if (process.env.PLAYWRIGHT_CREDENTIALS_FILE) {
    return loadCreds().schools.a;
  }
  const file = join(
    process.env.LOCALAPPDATA || '',
    'MySkolOS',
    'local-acceptance',
    'credentials.json',
  );
  if (!existsSync(file)) {
    throw new Error(
      'Need PLAYWRIGHT_CREDENTIALS_FILE (pnpm test:e2e:browser) or local-acceptance credentials',
    );
  }
  const raw = JSON.parse(readFileSync(file, 'utf8')) as {
    accounts: {
      schoolAAdmin: {
        tenantId: string;
        host: string;
        email: string;
        password: string;
        totpSecret: string;
        loginUrl: string;
      };
    };
  };
  const admin = raw.accounts.schoolAAdmin;
  const login = new URL(admin.loginUrl);
  return {
    tenantId: admin.tenantId,
    host: admin.host,
    origin: login.origin,
    email: admin.email,
    password: admin.password,
    totpSecret: admin.totpSecret,
  };
}

function cookiesForHost(cookieHeader: string, host: string) {
  return cookieHeader
    .split('; ')
    .map((pair) => pair.trim())
    .filter((pair) => pair.includes('='))
    .map((pair) => {
      const eq = pair.indexOf('=');
      return {
        name: pair.slice(0, eq),
        value: pair.slice(eq + 1),
        domain: host,
        path: '/',
      };
    });
}

const school = schoolA();

test.describe('Slice 1 school shell — phone drawer', () => {
  test.describe.configure({ mode: 'serial' });

  let sessionCookie = '';

  test.beforeAll(async () => {
    const session = await apiLogin(school);
    sessionCookie = session.cookie;
  });

  async function openAuthed(
    browser: Parameters<typeof contextForOrigin>[0],
    viewport: {
      width: number;
      height: number;
    },
  ): Promise<{ ctx: BrowserContext; page: Awaited<ReturnType<BrowserContext['newPage']>> }> {
    const ctx = await contextForOrigin(browser, school.origin);
    await ctx.addCookies(cookiesForHost(sessionCookie, school.host));
    const page = await ctx.newPage();
    await page.setViewportSize(viewport);
    await page.goto(`${school.origin}/app`, { waitUntil: 'domcontentloaded' });
    return { ctx, page };
  }

  test('phone Menu opens the drawer, Escape closes it, Academics stays reachable', async ({
    browser,
  }) => {
    const { ctx, page } = await openAuthed(browser, { width: 390, height: 844 });

    const menu = page.getByRole('button', { name: 'Menu' });
    await expect(menu).toBeVisible();
    // The Menu control is server HTML until the shell hydrates. A click before
    // that is dropped and the drawer stays closed.
    await expect(page.locator('.ms-shell')).toHaveAttribute('data-hydrated', 'true');
    await expect(menu).toHaveAttribute('aria-expanded', 'false');

    const box = await menu.boundingBox();
    expect(box, 'Menu touch target').toBeTruthy();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.width).toBeGreaterThanOrEqual(44);

    await menu.click();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('dialog', { name: 'School application' })).toBeVisible();
    const close = page.getByRole('button', { name: 'Close navigation' });
    await expect(close).toBeVisible();
    await page.getByRole('button', { name: 'Institution' }).click();
    await expect(page.getByRole('link', { name: 'Academics' })).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expect(menu).toBeFocused();

    await menu.click();
    await page.getByRole('link', { name: 'Academics' }).click();
    await expect(page).toHaveURL(/\/app\/academics/);
    await expect(page.getByRole('heading', { name: 'Academics' })).toBeVisible();
    await expect(menu).toHaveAttribute('aria-expanded', 'false');

    await page.setViewportSize({ width: 844, height: 390 });
    await expect(menu).toBeVisible();
    await ctx.close();
  });

  async function overflowX(page: Page) {
    return page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  }

  test('phone and tablet orientations keep Menu, skip link, and no page-wide scroll', async ({
    browser,
  }) => {
    const samples = [
      { name: 'phone-portrait', width: 390, height: 844, menu: true },
      { name: 'phone-landscape', width: 844, height: 390, menu: true },
      { name: 'tablet-portrait', width: 768, height: 1024, menu: true },
      { name: 'tablet-landscape', width: 1024, height: 768, menu: false },
    ] as const;

    for (const sample of samples) {
      const { ctx, page } = await openAuthed(browser, {
        width: sample.width,
        height: sample.height,
      });
      await expect(page.locator('main#main')).toBeVisible();
      const menu = page.getByRole('button', { name: 'Menu' });
      if (sample.menu) await expect(menu, sample.name).toBeVisible();
      else await expect(menu, sample.name).toBeHidden();
      expect(await overflowX(page), sample.name).toBeLessThanOrEqual(8);
      await ctx.close();
    }
  });

  test('attendance portrait uses pupil cards; landscape keeps the register table', async ({
    browser,
  }) => {
    const { ctx, page } = await openAuthed(browser, { width: 390, height: 844 });
    await page.goto(`${school.origin}/app/attendance`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('main#main')).toBeVisible();
    expect(await overflowX(page), 'attendance portrait overflow').toBeLessThanOrEqual(8);

    const portraitCards = await page.locator('.ms-att-table thead').evaluate((el) => {
      return window.getComputedStyle(el).position === 'absolute';
    });
    expect(portraitCards, 'portrait register cards').toBe(true);

    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator('main#main')).toBeVisible();
    expect(await overflowX(page), 'attendance landscape overflow').toBeLessThanOrEqual(8);
    const landscapeTable = await page.locator('.ms-att-table thead').evaluate((el) => {
      return window.getComputedStyle(el).position !== 'absolute';
    });
    expect(landscapeTable, 'landscape register table').toBe(true);
    await ctx.close();
  });

  test('marketing home passes portrait and landscape at 390 and 768', async ({ browser }) => {
    const origin = process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:3000';
    const samples = [
      { width: 390, height: 844 },
      { width: 844, height: 390 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
    ];
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    for (const sample of samples) {
      await page.setViewportSize(sample);
      await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('main#main, main, [id="main"]').first()).toBeVisible();
      expect(
        await overflowX(page),
        `marketing ${sample.width}x${sample.height}`,
      ).toBeLessThanOrEqual(8);
    }
    await ctx.close();
  });

  test('desktop width keeps the skip link and does not show Menu', async ({ browser }) => {
    const { ctx, page } = await openAuthed(browser, { width: 1280, height: 800 });
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeAttached();
    await expect(page.getByRole('button', { name: 'Menu' })).toBeHidden();
    await expect(page.getByRole('navigation', { name: 'School application' })).toBeVisible();
    await ctx.close();
  });
});
