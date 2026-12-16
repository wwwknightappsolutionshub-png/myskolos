/**
 * Step 17 public notices, pricing, brand slots, and plan-module denial.
 * Draft rows must stay off the public site. No testimonial is published.
 */
import { test, expect, type Page } from '@playwright/test';
import { loginViaUi, loadCreds } from './helpers';
import {
  loginPlatformViaUi,
  playwrightHarnessPlatformCreds,
  seedPlatformAdminWithMfa,
} from './platform-helpers';

test.describe.configure({ mode: 'serial' });

const PASSWORD = 'Pw-Step17-9xK2mQp!7';

function origin(): string {
  const webPort = process.env.PLAYWRIGHT_WEB_PORT;
  if (!webPort) throw new Error('PLAYWRIGHT_WEB_PORT is required');
  return `http://localhost:${webPort}`;
}

function panel(page: Page, title: string) {
  return page.locator('section').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
}

async function waitPublicPricingReady(page: Page) {
  await expect(page.getByText('Loading published plans.')).toHaveCount(0);
  await expect(page.getByText('Published plans could not be loaded.')).toHaveCount(0);
}

async function platformPost(page: Page, path: string, body: unknown): Promise<{ status: number; data: Record<string, unknown> }> {
  return page.evaluate(
    async ({ path, body }) => {
      const csrfRes = await fetch('/api/v1/auth/csrf', { credentials: 'include' });
      const csrf = (await csrfRes.json()) as { csrfToken?: string };
      const res = await fetch(`/api/v1/platform/cc${path}`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': csrf.csrfToken ?? '',
        },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      return { status: res.status, data };
    },
    { path, body },
  );
}

async function fillNotice(
  page: Page,
  input: { kind: string; title: string; body: string; status: string; effectiveOn: string },
): Promise<void> {
  const form = panel(page, 'Public notices');
  await expect(form.locator('tr', { hasText: input.kind })).toBeVisible();
  await form.locator('#cc-documents-kind').fill(input.kind);
  await form.locator('#cc-documents-title').fill(input.title);
  await form.locator('#cc-documents-body').fill(input.body.replace(/\s+/g, ' ').trim());
  await form.locator('#cc-documents-status').fill(input.status);
  const effective = /^\d{4}-\d{2}-\d{2}/.test(input.effectiveOn) ? input.effectiveOn.slice(0, 10) : '2026-11-09';
  await form.locator('#cc-documents-effectiveOn').fill(effective);
  const saved = page.waitForResponse(
    (res) => res.url().includes('/platform/cc/public-documents') && res.request().method() === 'POST',
  );
  await form.getByRole('button', { name: 'Create' }).click();
  expect((await saved).ok()).toBeTruthy();
  await expect(form.getByText('Saved.')).toBeVisible();
}

test('public notices, pricing, brand, and school denial', async ({ page, browser }) => {
  // This one journey compiles many screens. A clean run reached the last
  // redirect at about two minutes, so three minutes is the limit.
  test.setTimeout(240_000);
  const base = origin();
  const creds = loadCreds();

  await page.setViewportSize({ width: 1280, height: 800 });
  const marketing = await page.goto(`${base}/api/v1/public/marketing`, { waitUntil: 'domcontentloaded' });
  expect(marketing?.ok()).toBeTruthy();
  const before = (await marketing!.json()) as {
    documents: Array<{ kind: string; title: string; body: string; effectiveOn: string | null }>;
    plans: Array<{ code: string; name: string }>;
    testimonials: unknown[];
    registration: string;
    livePayments: boolean;
  };
  expect(before.registration).toBe('disabled');
  expect(before.livePayments).toBe(false);
  expect(before.testimonials).toEqual([]);
  expect(before.plans.some((plan) => plan.code === 'sample-illustrative')).toBe(false);
  const privacy = before.documents.find((row) => row.kind === 'privacy');
  const processing = before.documents.find((row) => row.kind === 'data_processing');
  expect(privacy?.body.length).toBeGreaterThan(40);
  expect(processing?.body.length).toBeGreaterThan(40);

  await page.goto(`${base}/privacy`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: privacy!.title })).toBeVisible();
  await expect(page.getByText(privacy!.body.slice(0, 80))).toBeVisible();
  const footer = page.getByRole('navigation', { name: 'Footer' });
  await expect(footer.locator('a[href="/pricing"]')).toBeVisible();
  await expect(footer.locator('a[href="/data-processing"]')).toBeVisible();
  const font = await page.evaluate(() => ({
    family: getComputedStyle(document.body).fontFamily,
    ui: getComputedStyle(document.documentElement).getPropertyValue('--font-ui'),
    display: getComputedStyle(document.documentElement).getPropertyValue('--font-display'),
  }));
  expect(font.family.toLowerCase()).not.toContain('morganite');
  expect(font.ui.length).toBeGreaterThan(0);
  expect(font.display.length).toBeGreaterThan(0);

  await page.goto(`${base}/pricing`, { waitUntil: 'domcontentloaded' });
  await waitPublicPricingReady(page);
  await expect(page.getByText('Sample — not an approved price')).toHaveCount(0);
  await expect(page.getByText(/payment successful|checkout complete/i)).toHaveCount(0);
  const publishedCopy = page.getByText(
    /These figures are the published plans|These figures are editable by the platform owner/,
  );
  const emptyCopy = page.getByText(/No subscription plan is published/i);
  if (await publishedCopy.count()) {
    await expect(publishedCopy.first()).toBeVisible();
    for (const plan of before.plans) {
      await expect(page.getByText(plan.name, { exact: false })).toBeVisible();
    }
  } else {
    await expect(emptyCopy).toBeVisible();
    await expect(page.getByText('Public paid registration is off')).toBeVisible();
  }

  const platform = playwrightHarnessPlatformCreds();
  const admin = await seedPlatformAdminWithMfa(
    platform,
    `pw.step17.ui.${Date.now()}@local-accept.test`,
    PASSWORD,
  );
  await loginPlatformViaUi(page, admin);
  await page.goto(`${base}/platform/billing`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Billing' })).toBeVisible();
  const notices = panel(page, 'Public notices');
  const privacyRow = notices.locator('tr', { hasText: 'privacy' });
  const revisionBefore = await privacyRow.locator('td').nth(3).innerText();

  const draftMarker = `QA draft notice ${Date.now()} is not for the public page.`;
  await fillNotice(page, {
    kind: 'privacy',
    title: 'QA draft privacy',
    body: draftMarker,
    status: 'draft',
    effectiveOn: '2026-11-09',
  });
  await expect(privacyRow.locator('td').nth(3)).not.toHaveText(revisionBefore);
  await expect(privacyRow.locator('td').nth(2)).toHaveText('draft');

  await page.goto(`${base}/privacy`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('This notice is not published yet.')).toBeVisible();
  await expect(page.getByText(draftMarker)).toHaveCount(0);

  await page.goto(`${base}/platform/billing`, { waitUntil: 'domcontentloaded' });
  await fillNotice(page, {
    kind: 'privacy',
    title: privacy!.title,
    body: privacy!.body,
    status: 'published',
    effectiveOn: privacy!.effectiveOn ?? '2026-11-09',
  });
  await page.goto(`${base}/privacy`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: privacy!.title })).toBeVisible();
  await expect(page.getByText('This notice is not published yet.')).toHaveCount(0);

  await page.goto(`${base}/platform/billing`, { waitUntil: 'domcontentloaded' });
  await fillNotice(page, {
    kind: 'data_processing',
    title: 'QA draft processing',
    body: draftMarker,
    status: 'draft',
    effectiveOn: '2026-11-09',
  });
  await page.goto(`${base}/data-processing`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('This notice is not published yet.')).toBeVisible();
  await expect(page.getByText(draftMarker)).toHaveCount(0);
  await page.goto(`${base}/platform/billing`, { waitUntil: 'domcontentloaded' });
  await fillNotice(page, {
    kind: 'data_processing',
    title: processing!.title,
    body: processing!.body,
    status: 'published',
    effectiveOn: processing!.effectiveOn ?? '2026-11-09',
  });

  const brand = panel(page, 'Brand files');
  await expect(brand.locator('.ms-empty, table')).toBeVisible();
  await brand.locator('#cc-brand-slot').fill('primary_logo');
  await brand.locator('#cc-brand-mediaPath').fill('/pwa/mark.svg');
  await brand.locator('#cc-brand-altText').fill('QA logo');
  await brand.locator('#cc-brand-status').fill('draft');
  await brand.getByRole('button', { name: 'Create' }).click();
  await expect(brand.getByText('Saved.')).toBeVisible();
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('img[alt="QA logo"]')).toHaveCount(0);

  await page.goto(`${base}/platform/billing`, { waitUntil: 'domcontentloaded' });
  const brandAgain = panel(page, 'Brand files');
  await expect(brandAgain.locator('.ms-empty, table')).toBeVisible();
  await brandAgain.locator('#cc-brand-slot').fill('primary_logo');
  await brandAgain.locator('#cc-brand-mediaPath').fill('/pwa/mark.svg');
  await brandAgain.locator('#cc-brand-altText').fill('QA logo');
  await brandAgain.locator('#cc-brand-status').fill('published');
  await brandAgain.getByRole('button', { name: 'Create' }).click();
  await expect(brandAgain.getByText('Saved.')).toBeVisible();
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('img[alt="QA logo"]').first()).toBeVisible();
  await page.goto(`${base}/privacy`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('img[alt="QA logo"]').first()).toBeVisible();

  await page.goto(`${base}/platform/billing`, { waitUntil: 'domcontentloaded' });
  const quotes = panel(page, 'Testimonials');
  await expect(quotes.locator('.ms-empty, table')).toBeVisible();
  await quotes.locator('#cc-testimonials-quote').fill('QA unpublished quote must stay private.');
  await quotes.locator('#cc-testimonials-attribution').fill('QA Person');
  await quotes.locator('#cc-testimonials-roleLabel').fill('Not a customer');
  await quotes.locator('#cc-testimonials-sortOrder').fill('9');
  await quotes.locator('#cc-testimonials-status').fill('draft');
  await quotes.locator('#cc-testimonials-altText').fill('none');
  await quotes.getByRole('button', { name: 'Create' }).click();
  await expect(quotes.getByText('Saved.')).toBeVisible();
  await page.goto(`${base}/pricing`, { waitUntil: 'domcontentloaded' });
  await waitPublicPricingReady(page);
  await expect(page.getByText('QA unpublished quote must stay private.')).toHaveCount(0);
  await expect(page.getByText('QA Person')).toHaveCount(0);

  await page.goto(`${base}/platform/billing`, { waitUntil: 'domcontentloaded' });
  const catalogue = panel(page, 'Plan catalogue');
  await expect(catalogue.locator('table')).toBeVisible();
  await catalogue.locator('#cc-plans-code').fill('step17qa');
  await catalogue.locator('#cc-plans-name').fill('Browser plan QA');
  await catalogue.locator('#cc-plans-description').fill('Verification plan. Not a live price.');
  await catalogue.locator('#cc-plans-monthlyPriceMinor').fill('1000');
  await catalogue.locator('#cc-plans-annualPriceMinor').fill('12000');
  await catalogue.locator('#cc-plans-publicationStatus').fill('published');
  await catalogue.locator('#cc-plans-moduleCodes').fill('fees,hostels');
  await catalogue.locator('#cc-plans-taxLabel').fill('QA tax label');
  await catalogue.locator('#cc-plans-taxNote').fill('Not tax advice.');
  await catalogue.locator('#cc-plans-smsEnabled').fill('false');
  await catalogue.locator('#cc-plans-whatsappEnabled').fill('false');
  await catalogue.getByRole('button', { name: 'Create' }).click();
  await expect(catalogue.getByText('Saved.')).toBeVisible();
  await page.goto(`${base}/pricing`, { waitUntil: 'domcontentloaded' });
  await waitPublicPricingReady(page);
  await expect(page.getByText('Browser plan QA')).toBeVisible();
  await expect(page.getByText('Monthly NGN 10.00.')).toBeVisible();
  await expect(page.getByText('Annual NGN 120.00.')).toBeVisible();
  await expect(page.getByText('Tax label: QA tax label.')).toBeVisible();
  await expect(page.getByText(/fees, hostels/)).toBeVisible();
  await expect(page.getByText(/payment successful|checkout complete/i)).toHaveCount(0);

  await page.goto(`${base}/platform/billing`, { waitUntil: 'domcontentloaded' });
  const unpublish = panel(page, 'Plan catalogue');
  await expect(unpublish.locator('table')).toBeVisible();
  await unpublish.locator('#cc-plans-code').fill('step17qa');
  await unpublish.locator('#cc-plans-name').fill('Browser plan QA');
  await unpublish.locator('#cc-plans-description').fill('Verification plan. Not a live price.');
  await unpublish.locator('#cc-plans-monthlyPriceMinor').fill('1000');
  await unpublish.locator('#cc-plans-annualPriceMinor').fill('12000');
  await unpublish.locator('#cc-plans-publicationStatus').fill('draft');
  await unpublish.locator('#cc-plans-moduleCodes').fill('fees');
  await unpublish.locator('#cc-plans-taxLabel').fill('QA tax label');
  await unpublish.locator('#cc-plans-taxNote').fill('Not tax advice.');
  await unpublish.locator('#cc-plans-smsEnabled').fill('false');
  await unpublish.locator('#cc-plans-whatsappEnabled').fill('false');
  await unpublish.getByRole('button', { name: 'Create' }).click();
  await expect(unpublish.getByText('Saved.')).toBeVisible();
  await page.goto(`${base}/pricing`, { waitUntil: 'domcontentloaded' });
  await waitPublicPricingReady(page);
  await expect(page.getByText('Browser plan QA')).toHaveCount(0);
  await expect(page.getByText('sample-illustrative')).toHaveCount(0);

  const listed = await platformPost(page, '/plans', {
    code: 'step17qa',
    name: 'Browser plan QA',
    description: 'Verification plan. Not a live price.',
    monthlyPriceMinor: 0,
    annualPriceMinor: 0,
    publicationStatus: 'draft',
    moduleCodes: ['fees'],
    taxLabel: '',
    taxNote: '',
    smsEnabled: false,
    whatsappEnabled: false,
  });
  expect(listed.status).toBe(201);
  const planId = String((listed.data.plan as { id: string }).id);
  const currentEntitlements = await page.evaluate(async () => {
    const res = await fetch('/api/v1/platform/cc/entitlements', { credentials: 'include' });
    return (await res.json()) as { entitlements: Array<{ tenantId: string; planId: string; status: string }> };
  });
  const previous = currentEntitlements.entitlements.find(
    (row) => row.tenantId === creds.schools.a.tenantId && row.status === 'active',
  );

  const assigned = await platformPost(page, '/entitlements', {
    tenantId: creds.schools.a.tenantId,
    planId,
    seatsLimit: '100',
    aiEnabled: 'false',
    aiMonthlyTokenAllowance: '2000000',
    announcementEmailDailyCap: '200',
    notes: 'Step 17 browser verification',
  });
  expect(assigned.status).toBe(201);

  const school = await browser.newPage();
  await school.setViewportSize({ width: 1280, height: 800 });
  await loginViaUi(school, creds.schools.a, { next: '/app/setup', heading: 'School setup' });
  await school.goto(`${creds.schools.a.origin}/app/setup`, { waitUntil: 'domcontentloaded' });
  const denied = await school.evaluate(async () => {
    const res = await fetch('/api/v1/hostels', { credentials: 'include' });
    const body = (await res.json().catch(() => ({}))) as { code?: string };
    return { status: res.status, code: body.code ?? '' };
  });
  expect(denied.status).toBe(403);
  expect(denied.code).toBe('PLAN_MODULE_DISABLED');
  const platformDenied = await school.evaluate(async () => {
    const res = await fetch('/api/v1/platform/cc/plans', { credentials: 'include' });
    return res.status;
  });
  expect(platformDenied).toBeGreaterThanOrEqual(400);

  const restoredModules = await platformPost(page, '/plans', {
    code: 'step17qa',
    name: 'Browser plan QA',
    description: 'Verification plan. Not a live price.',
    monthlyPriceMinor: 0,
    annualPriceMinor: 0,
    publicationStatus: 'draft',
    moduleCodes: ['fees', 'hostels'],
    taxLabel: '',
    taxNote: '',
    smsEnabled: false,
    whatsappEnabled: false,
  });
  expect(restoredModules.status).toBe(201);
  const allowed = await school.evaluate(async () => {
    const res = await fetch('/api/v1/hostels', { credentials: 'include' });
    const body = (await res.json().catch(() => ({}))) as { code?: string };
    return { status: res.status, code: body.code ?? '' };
  });
  expect(allowed.code).not.toBe('PLAN_MODULE_DISABLED');
  expect(allowed.status).toBeLessThan(500);

  if (previous?.planId) {
    await platformPost(page, '/entitlements', {
      tenantId: creds.schools.a.tenantId,
      planId: previous.planId,
      seatsLimit: '100',
      aiEnabled: 'false',
      aiMonthlyTokenAllowance: '2000000',
      announcementEmailDailyCap: '200',
      notes: 'Restored after Step 17 browser verification',
    });
  }

  const teacher = await browser.newPage();
  await loginViaUi(teacher, creds.schools.aTeacher, {
    next: '/app/notifications',
    heading: 'Notifications',
  });
  const teacherPlatform = await teacher.evaluate(async () => {
    const res = await fetch('/api/v1/platform/cc/public-documents', { credentials: 'include' });
    return res.status;
  });
  expect(teacherPlatform).toBeGreaterThanOrEqual(400);
  // A school teacher is sent to platform login. Commit on the redirect;
  // waiting for the login document made the navigation abort while that page compiled.
  await teacher.goto(`${base}/platform/billing`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await expect(teacher).toHaveURL(/\/platform\/welcome/);
  await expect(teacher.getByRole('heading', { name: 'Public notices' })).toHaveCount(0);

  await page.goto(`${base}/platform/billing`, { waitUntil: 'domcontentloaded' });
  const hideLogo = panel(page, 'Brand files');
  await expect(hideLogo.locator('table')).toBeVisible();
  await hideLogo.locator('#cc-brand-slot').fill('primary_logo');
  await hideLogo.locator('#cc-brand-mediaPath').fill('/pwa/mark.svg');
  await hideLogo.locator('#cc-brand-altText').fill('QA logo');
  await hideLogo.locator('#cc-brand-status').fill('draft');
  await hideLogo.getByRole('button', { name: 'Create' }).click();
  await expect(hideLogo.getByText('Saved.')).toBeVisible();

  for (const width of [768, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`${base}/privacy`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: privacy!.title })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    );
    expect(overflow).toBe(true);
    await page.goto(`${base}/pricing`, { waitUntil: 'domcontentloaded' });
    await waitPublicPricingReady(page);
    await expect(page.getByRole('navigation', { name: 'Footer' }).getByRole('link', { name: 'Privacy' })).toBeVisible();
  }

  await school.close();
  await teacher.close();
});
