import { expect, test } from '@playwright/test';
import { openPublicNav, playwrightLoopbackOrigin } from './helpers';

const BASE = playwrightLoopbackOrigin();

const PUBLIC_PATHS = [
  '/',
  '/modules',
  '/pricing',
  '/about',
  '/security',
  '/contact',
  '/resources',
  '/privacy',
  '/terms',
] as const;

test.describe('MKT-01 marketing site', () => {
  for (const path of PUBLIC_PATHS) {
    test(`public page ${path} renders with skip link and unique title`, async ({ page }) => {
      await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('link', { name: 'Skip to content' })).toBeAttached();
      await expect(page.getByRole('link', { name: 'MySkolOS' }).first()).toBeVisible();
      const title = await page.title();
      expect(title.toLowerCase()).toContain('myskolos');
      await expect(page.locator('main#main')).toBeVisible();
    });
  }

  test('home hero v6 stacks copy above compare on mobile', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    const copy = page.locator('.hero-copy');
    const visual = page.locator('.hero-visual--compare');
    await expect(copy).toBeVisible();
    await expect(visual).toBeVisible();
    const tops = await page.evaluate(() => {
      const c = document.querySelector('.hero-copy');
      const v = document.querySelector('.hero-visual--compare');
      if (!c || !v) return { copyTop: 0, visualTop: 0 };
      return {
        copyTop: c.getBoundingClientRect().top,
        visualTop: v.getBoundingClientRect().top,
      };
    });
    expect(tops.copyTop).toBeLessThan(tops.visualTop);
  });

  test('home hero v6 before/after compare is wired', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    const hero = page.locator('section.hero.hero--story');
    await expect(hero).toBeVisible();
    await expect(hero.getByRole('heading', { level: 1 })).toContainText(/Stop reconciling versions/i);
    await expect(hero.getByRole('heading', { level: 1 })).toContainText(/Unify your school system/i);
    await expect(page.locator('.hero-compare-brandbar-tag')).toContainText(/One School\. One Record Unified/i);
    await expect(page.locator('.hero-compare-chapters')).toBeVisible();
    await expect(page.locator('.hero-compare-stage')).toBeVisible();
    await expect(page.locator('.hero-compare-brandbar .hero-compare-wordmark')).toHaveText(
      'MySkolOS',
    );
    await expect(page.getByRole('tab', { name: 'Fees' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'One record' })).toBeVisible();
    const copy = page.locator('.hero-copy');
    const visual = page.locator('.hero-visual--compare.hero-visual--height-locked');
    await expect(copy).toBeVisible();
    await expect(visual).toBeVisible();
    const heights = await page.evaluate(() => {
      const c = document.querySelector('.hero-copy');
      const v = document.querySelector('.hero-visual--compare');
      if (!c || !v) return { copy: 0, visual: 0 };
      return {
        copy: Math.round(c.getBoundingClientRect().height),
        visual: Math.round(v.getBoundingClientRect().height),
      };
    });
    expect(Math.abs(heights.copy - heights.visual)).toBeLessThanOrEqual(2);
  });

  test('home structured data is present and truthful', async ({ page }) => {
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    const json = await page.locator('script[type="application/ld+json"]').first().textContent();
    expect(json).toBeTruthy();
    const data = JSON.parse(json!);
    expect(data['@type']).toBe('SoftwareApplication');
    expect(data.name).toBe('MySkolOS');
    expect(JSON.stringify(data).toLowerCase()).not.toContain('aggregaterating');
  });

  test('internal nav from home reaches features; marketing pages reach contact', async ({
    page,
  }) => {
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    const homeNav = await openPublicNav(page);
    await homeNav.getByRole('link', { name: 'Features' }).click();
    await expect(page).toHaveURL(/\/features$/);
    await expect(
      page.getByRole('heading', { name: /One system for the whole school day/i }),
    ).toBeVisible();

    await page.goto(`${BASE}/modules`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: /What MySkolOS covers/i })).toBeVisible();
    const marketingNav = await openPublicNav(page);
    await marketingNav.getByRole('link', { name: 'Contact' }).click();
    await expect(page).toHaveURL(/\/contact$/);
    await expect(page.getByRole('heading', { name: 'Contact' })).toBeVisible();
  });

  test('keyboard can reach skip link and primary CTA', async ({ page }) => {
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).toBeFocused();
    await skip.press('Enter');
    await expect(page.locator('main#main')).toBeVisible();
  });

  test('contact API accepts valid inquiry and rejects empty body', async ({ request }) => {
    const ok = await request.post(`${BASE}/api/marketing/contact`, {
      data: {
        name: 'Test Operator',
        email: 'operator@school.example',
        organisation: 'Synthetic Academy',
        message: 'Evaluating MySkolOS for a local pilot with synthetic data only.',
      },
    });
    expect(ok.status()).toBe(202);
    expect((await ok.json()).code).toBe('ACCEPTED');

    const bad = await request.post(`${BASE}/api/marketing/contact`, {
      data: { name: '', email: 'bad', organisation: '', message: 'x' },
    });
    expect(bad.status()).toBe(400);
    expect((await bad.json()).code).toBe('VALIDATION');
  });

  test('contact form validates and accepts local inquiry', async ({ page }) => {
    await page.goto(`${BASE}/contact`, { waitUntil: 'networkidle' });
    const form = page.getByTestId('marketing-contact-form');
    await expect(form).toHaveAttribute('data-hydrated', 'true', { timeout: 20_000 });
    await form.getByLabel('Your name').fill('Test Operator');
    await form.getByLabel('Work email').fill('operator@school.example');
    await form.getByLabel('School or organisation').fill('Synthetic Academy');
    await form
      .getByLabel('Message')
      .fill('Evaluating MySkolOS for a local pilot with synthetic data only.');
    const responsePromise = page.waitForResponse(
      (r) => r.url().includes('/api/marketing/contact') && r.request().method() === 'POST',
    );
    await page.getByRole('button', { name: /Submit inquiry/i }).click();
    const response = await responsePromise;
    expect(response.status()).toBe(202);
    await expect(page.getByTestId('contact-form-success')).toContainText(
      /received your interest/i,
      { timeout: 15_000 },
    );
  });

  test('contact form rejects empty submission', async ({ page }) => {
    await page.goto(`${BASE}/contact`, { waitUntil: 'networkidle' });
    const form = page.getByTestId('marketing-contact-form');
    await expect(form).toHaveAttribute('data-hydrated', 'true', { timeout: 20_000 });
    const responsePromise = page.waitForResponse(
      (r) => r.url().includes('/api/marketing/contact') && r.request().method() === 'POST',
    );
    await page.getByRole('button', { name: /Submit inquiry/i }).click();
    const response = await responsePromise;
    expect(response.status()).toBe(400);
    await expect(page.getByTestId('contact-form-error')).toBeVisible({ timeout: 15_000 });
  });

  test('robots and sitemap exclude private routes', async ({ request }) => {
    const robots = await request.get(`${BASE}/robots.txt`);
    expect(robots.ok()).toBeTruthy();
    const robotsText = await robots.text();
    expect(robotsText).toContain('Disallow: /app/');
    expect(robotsText).toContain('Disallow: /welcome');
    expect(robotsText).toContain('Disallow: /onboarding');
    expect(robotsText).toContain('Disallow: /platform/');

    const sitemap = await request.get(`${BASE}/sitemap.xml`);
    expect(sitemap.ok()).toBeTruthy();
    const xml = await sitemap.text();
    for (const path of ['/modules', '/security', '/privacy', '/terms', '/contact']) {
      expect(xml).toContain(path);
    }
    expect(xml).not.toContain('/app/');
    expect(xml).not.toContain('/welcome');
  });

  test('pricing page shows published plans truthfully', async ({ page, request }) => {
    const api = await request.get(`${BASE}/api/v1/public/marketing`);
    expect(api.ok()).toBeTruthy();
    const marketing = (await api.json()) as {
      plans: Array<{ code: string; name: string }>;
    };
    await page.goto(`${BASE}/pricing`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Loading published plans.')).toHaveCount(0);
    const body = await page.locator('main#main').innerText();
    expect(body).not.toMatch(/Sample — not an approved price/i);
    expect(body).not.toMatch(/payment successful|checkout complete/i);
    const showsPublished = /These figures are the published plans|These figures are editable by the platform owner/.test(
      body,
    );
    const showsEmpty = /No subscription plan is published/i.test(body);
    expect(showsPublished || showsEmpty).toBeTruthy();
    if (showsEmpty) {
      expect(body).toMatch(/Public paid registration is off/i);
      expect(body).not.toMatch(/₦\s*\d/);
    } else {
      expect(showsPublished).toBeTruthy();
      for (const plan of marketing.plans) {
        expect(body).toContain(plan.name);
      }
    }
  });
});
