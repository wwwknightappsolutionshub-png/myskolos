/**
 * Focused Playwright coverage for break-glass retrospective review on /platform/support-grants.
 * Uses the Playwright browser harness (School A/B + PLAYWRIGHT_* ports). Synthetic data only.
 */
import { test, expect, type Page } from '@playwright/test';
import {
  backdateGrantCreatedAt,
  createBreakGlassGrant,
  playwrightHarnessPlatformCreds,
  loginPlatformViaUi,
  platformApiLogin,
  revokeGrant,
  seedPlatformAdminWithMfa,
  type LocalAcceptanceCreds,
  type PlatformAccountCred,
  type PlatformApiSession,
} from './platform-helpers';
import { playwrightLoopbackOrigin } from './helpers';

test.describe.configure({ mode: 'serial' });

const FIXTURE_PASSWORD = 'Pw-Retro-Fixture-9xK2mQp!7';

function pendingGetMatcher(url: string): boolean {
  return url.includes('/platform/support-grants/break-glass/pending-retrospective');
}

function reviewPostMatcher(url: string, grantId: string): boolean {
  return (
    url.includes(`/platform/support-grants/${grantId}/retrospective-review`) &&
    !url.includes('pending-retrospective')
  );
}

function platformUiOrigin(): string {
  const webPort = process.env.PLAYWRIGHT_WEB_PORT;
  return webPort ? `http://localhost:${webPort}` : playwrightLoopbackOrigin();
}

async function openSupportGrants(page: Page): Promise<void> {
  await page.goto(`${platformUiOrigin()}/platform/support-grants`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(page.getByRole('heading', { name: 'Break-glass retrospective' })).toBeVisible({
    timeout: 30_000,
  });
}

test.describe('Break-glass retrospective review UI', () => {
  let creds: LocalAcceptanceCreds;
  let requester: PlatformAccountCred & { id: string };
  let reviewer: PlatformAccountCred & { id: string };
  const createdGrantIds: string[] = [];

  test.beforeAll(async () => {
    creds = playwrightHarnessPlatformCreds();
    const stamp = Date.now();
    requester = await seedPlatformAdminWithMfa(
      creds,
      `pw.retro.req.${stamp}@local-accept.test`,
      FIXTURE_PASSWORD,
    );
    reviewer = await seedPlatformAdminWithMfa(
      creds,
      `pw.retro.rev.${stamp}@local-accept.test`,
      FIXTURE_PASSWORD,
    );
  });

  test.afterAll(async () => {
    if (!creds || createdGrantIds.length === 0) return;
    try {
      const session = await platformApiLogin(creds, reviewer);
      for (const id of createdGrantIds) {
        await revokeGrant(creds, session, id).catch(() => undefined);
      }
    } catch {
      // Best-effort cleanup only — do not fail the suite on teardown.
    }
  });

  test('A+B: overdue pending item renders; independent review POST succeeds', async ({
    page,
  }) => {
    const purpose = `PW retro overdue ${Date.now()}`;
    const ticketRef = `INC-PW-${String(Date.now()).slice(-8)}`;
    const requesterSession = await platformApiLogin(creds, requester);
    const grant = await createBreakGlassGrant(creds, requesterSession, {
      tenantId: creds.accounts.schoolBAdmin.tenantId,
      purpose,
      ticketRef,
    });
    createdGrantIds.push(grant.id);
    await backdateGrantCreatedAt(grant.id, 5);

    await loginPlatformViaUi(page, reviewer);

    const pendingWait = page.waitForResponse(
      (r) => pendingGetMatcher(r.url()) && r.request().method() === 'GET',
      { timeout: 45_000 },
    );
    await openSupportGrants(page);
    const pendingRes = await pendingWait;
    expect(pendingRes.status()).toBe(200);
    const pendingBody = (await pendingRes.json()) as { grants?: Array<{ id: string }> };
    expect(pendingBody.grants?.some((g) => g.id === grant.id)).toBe(true);

    const item = page.locator('.ms-sg-retro-card', { hasText: purpose });
    await expect(item).toBeVisible({ timeout: 20_000 });
    await expect(item.getByText(ticketRef)).toBeVisible();
    await expect(item.getByText('review due')).toBeVisible();
    await expect(item.locator(`#sg-retro-notes-${grant.id}`)).toBeEnabled();

    const notes = 'Independent Playwright review of synthetic emergency access — justified.';
    await item.locator(`#sg-retro-notes-${grant.id}`).fill(notes);

    const postWait = page.waitForResponse(
      (r) =>
        reviewPostMatcher(r.url(), grant.id) &&
        r.request().method() === 'POST' &&
        r.status() !== 0,
      { timeout: 45_000 },
    );
    await item.getByRole('button', { name: 'Record review' }).click();
    const postRes = await postWait;
    expect(postRes.status()).toBe(200);
    const postJson = (await postRes.json()) as { id?: string };
    expect(postJson.id).toBe(grant.id);
    const postPayload = postRes.request().postDataJSON() as { notes?: string };
    expect(postPayload.notes).toBe(notes);

    await expect(page.getByText('Retrospective review recorded.')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.ms-sg-retro-card', { hasText: purpose })).toHaveCount(0, {
      timeout: 20_000,
    });
  });

  test('C: empty pending list shows dedicated empty state (not error)', async ({ page }) => {
    await loginPlatformViaUi(page, reviewer);
    await page.route('**/api/v1/platform/support-grants/break-glass/pending-retrospective', async (route) => {
      if (route.request().method() !== 'GET') {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ grants: [] }),
      });
    });

    await openSupportGrants(page);
    await expect(
      page.getByText('No break-glass grants awaiting retrospective review.'),
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Pending retrospective list unavailable')).toHaveCount(0);
    await expect(
      page.getByText('Unable to load pending break-glass retrospective reviews.'),
    ).toHaveCount(0);
  });

  test('D: API failure shows error state; Refresh retries', async ({ page }) => {
    await loginPlatformViaUi(page, reviewer);
    let failMode = true;
    await page.route('**/api/v1/platform/support-grants/break-glass/pending-retrospective', async (route) => {
      if (route.request().method() !== 'GET') {
        await route.continue();
        return;
      }
      if (failMode) {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'INTERNAL_ERROR' }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ grants: [] }),
      });
    });

    await openSupportGrants(page);
    await expect(page.getByRole('alert').filter({ hasText: /Unable to load pending/i })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText('Pending retrospective list unavailable')).toBeVisible();
    await expect(
      page.getByText('No break-glass grants awaiting retrospective review.'),
    ).toHaveCount(0);

    failMode = false;
    const refreshWait = page.waitForResponse(
      (r) => pendingGetMatcher(r.url()) && r.request().method() === 'GET' && r.status() === 200,
      { timeout: 30_000 },
    );
    await page.getByRole('button', { name: 'Refresh' }).click();
    await refreshWait;
    await expect(
      page.getByText('No break-glass grants awaiting retrospective review.'),
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Pending retrospective list unavailable')).toHaveCount(0);
  });

  test('E: self-review UI blocked; backend denies self POST; unauth POST denied', async ({
    page,
    context,
  }) => {
    const purpose = `PW retro self ${Date.now()}`;
    const ticketRef = `INC-SELF-${String(Date.now()).slice(-8)}`;
    const requesterSession: PlatformApiSession = await platformApiLogin(creds, requester);
    const grant = await createBreakGlassGrant(creds, requesterSession, {
      tenantId: creds.accounts.schoolBAdmin.tenantId,
      purpose,
      ticketRef,
    });
    createdGrantIds.push(grant.id);
    await backdateGrantCreatedAt(grant.id, 5);

    await loginPlatformViaUi(page, requester);
    await openSupportGrants(page);

    const item = page.locator('.ms-sg-retro-card', { hasText: purpose });
    await expect(item).toBeVisible({ timeout: 20_000 });
    await expect(
      item.getByText(/You requested this grant/i),
    ).toBeVisible();
    await expect(item.getByRole('button', { name: 'Record review' })).toBeDisabled();
    await expect(item.locator(`#sg-retro-notes-${grant.id}`)).toBeDisabled();

    // Authoritative backend deny (bypass UI disable via same-session fetch).
    const selfDeny = await page.evaluate(async (grantId) => {
      const csrfRes = await fetch('/api/v1/auth/csrf', { credentials: 'include', cache: 'no-store' });
      const csrf = (await csrfRes.json()) as { csrfToken?: string };
      const res = await fetch(`/api/v1/platform/support-grants/${grantId}/retrospective-review`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrf.csrfToken ?? '',
        },
        body: JSON.stringify({ notes: 'self review must fail via API' }),
      });
      const text = await res.text();
      let code: string | undefined;
      try {
        code = (JSON.parse(text) as { code?: string }).code;
      } catch {
        code = undefined;
      }
      return { status: res.status, code };
    }, grant.id);
    expect(selfDeny.status).toBe(403);
    expect(selfDeny.code).toBe('GRANT_SELF_REVIEW');
    await expect(page.getByText('Retrospective review recorded.')).toHaveCount(0);

    // Unauthorised: no platform session.
    await context.clearCookies();
    const unauth = await page.evaluate(async (grantId) => {
      const res = await fetch(`/api/v1/platform/support-grants/${grantId}/retrospective-review`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes: 'unauthorised must fail' }),
      });
      return { status: res.status };
    }, grant.id);
    expect([401, 403]).toContain(unauth.status);
  });
});
