import { expect, test } from '@playwright/test';
import {
  A11Y_ORIENTATIONS,
  A11Y_VIEWPORTS,
  AUTHENTICATED_SCHOOL_A11Y_PATHS,
  expectAppShellKeyboardBasics,
  expectNoSeriousAxeViolations,
  MARKETING_A11Y_PATHS,
} from './a11y-helpers';
import {
  apiLogin,
  contextForOrigin,
  loadCreds,
  fillPasswordLogin,
  loginAs,
  loopbackRequest,
  playwrightLoopbackOrigin,
  signInButton,
  type SchoolCred,
} from './helpers';

const BASE = playwrightLoopbackOrigin();

test.describe('A11Y-01 marketing WCAG 2.2 AA automated checks', () => {
  for (const path of MARKETING_A11Y_PATHS) {
    test(`axe serious/critical clean: ${path}`, async ({ page }) => {
      await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('main#main')).toBeVisible();
      await expectNoSeriousAxeViolations(page, `marketing ${path}`);
    });
  }

  test('skip link moves focus to main on home', async ({ page }) => {
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).toBeFocused();
    await skip.press('Enter');
    await expect(page.locator('main#main')).toBeFocused();
  });

  test('home has no button-inside-link nesting', async ({ page }) => {
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    const nested = page.locator('a .ms-btn, a button');
    await expect(nested).toHaveCount(0);
  });

  test('contact form error feedback is focusable after invalid submit', async ({ page }) => {
    await page.goto(`${BASE}/contact`, { waitUntil: 'networkidle' });
    const form = page.getByTestId('marketing-contact-form');
    await expect(form).toHaveAttribute('data-hydrated', 'true');
    await page.getByRole('button', { name: /Submit inquiry/i }).click();
    const error = page.getByTestId('contact-form-error');
    await expect(error).toBeVisible();
    await expect(error).toBeFocused();
  });

  for (const vp of A11Y_VIEWPORTS) {
    test(`home reflow at ${vp.name} (${vp.width}px)`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('heading', { name: /MySkolOS/i }).first()).toBeVisible();
      const overflow = await page.evaluate(() => {
        const doc = document.documentElement;
        return doc.scrollWidth - doc.clientWidth;
      });
      expect(overflow, `unexpected horizontal overflow at ${vp.width}`).toBeLessThanOrEqual(1);
      await expectNoSeriousAxeViolations(page, `home ${vp.name}`);
    });
  }
});

test.describe('A11Y-01 unauthenticated auth surfaces', () => {
  test('login page axe + skip link', async ({ page }) => {
    await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await expectNoSeriousAxeViolations(page, 'login');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  });

  test('platform login axe clean', async ({ page }) => {
    await page.goto(`${BASE}/platform/login`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: /platform/i })).toBeVisible();
    await expectNoSeriousAxeViolations(page, 'platform login');
  });

  test('onboarding page axe clean', async ({ page }) => {
    await page.goto(`${BASE}/onboarding`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('main, [role="main"]').first()).toBeVisible();
    await expectNoSeriousAxeViolations(page, 'onboarding');
  });
});

test.describe('A11Y-01 authenticated school P0 journeys', () => {
  test.describe.configure({ mode: 'serial' });

  let school: SchoolCred;
  let studentId: string | null = null;
  let invoiceId: string | null = null;

  test.beforeAll(async () => {
    const creds = loadCreds();
    school = creds.schools.a;
    const stamp = Date.now();
    const session = await apiLogin(school);
    const headers = {
      Cookie: session.cookie,
      'x-csrf-token': session.csrf,
      'content-type': 'application/json',
    };

    const year = await loopbackRequest(school, 'POST', '/api/v1/school/academic-years', {
      headers,
      body: JSON.stringify({
        name: `AY-A11Y-${stamp}`,
        startsOn: '2026-09-01',
        endsOn: '2027-07-31',
      }),
    });
    if (year.status !== 201) {
      throw new Error(`a11y seed year failed: ${year.status} ${year.body.slice(0, 200)}`);
    }
    const yearId = (JSON.parse(year.body) as { academicYear: { id: string } }).academicYear.id;

    const term = await loopbackRequest(school, 'POST', '/api/v1/school/academic-terms', {
      headers,
      body: JSON.stringify({
        academicYearId: yearId,
        name: 'Term 1',
        startsOn: '2026-09-01',
        endsOn: '2026-12-15',
        sequenceNo: 1,
      }),
    });
    if (term.status !== 201) {
      throw new Error(`a11y seed term failed: ${term.status} ${term.body.slice(0, 200)}`);
    }
    const termId = (JSON.parse(term.body) as { academicTerm: { id: string } }).academicTerm.id;

    const grade = await loopbackRequest(school, 'POST', '/api/v1/school/grade-levels', {
      headers,
      body: JSON.stringify({
        code: `A${String(stamp).slice(-4)}`,
        displayName: 'A11Y Grade',
        educationStage: 'JSS',
        sequenceNo: Number(String(stamp).slice(-5)),
      }),
    });
    if (grade.status !== 201) {
      throw new Error(`a11y seed grade failed: ${grade.status}`);
    }
    const gradeId = (JSON.parse(grade.body) as { gradeLevel: { id: string } }).gradeLevel.id;

    const klass = await loopbackRequest(school, 'POST', '/api/v1/school/classes', {
      headers,
      body: JSON.stringify({
        academicYearId: yearId,
        gradeLevelId: gradeId,
        name: `A11Y ${stamp}`,
      }),
    });
    if (klass.status !== 201) {
      throw new Error(`a11y seed class failed: ${klass.status}`);
    }
    const classId = (JSON.parse(klass.body) as { class: { id: string } }).class.id;

    const student = await loopbackRequest(school, 'POST', '/api/v1/students', {
      headers,
      body: JSON.stringify({
        academicYearId: yearId,
        classGroupId: classId,
        givenName: `Ada${stamp}`,
        familyName: 'A11y',
        dateOfBirth: '2014-03-02',
        guardian: {
          givenName: 'Guard',
          familyName: 'A11y',
          relationship: 'parent',
          email: `g.a11y.${stamp}@example.test`,
        },
      }),
    });
    if (student.status !== 201) {
      throw new Error(`a11y seed student failed: ${student.status} ${student.body.slice(0, 200)}`);
    }
    studentId = (JSON.parse(student.body) as { student: { id: string } }).student.id;

    const schedule = await loopbackRequest(school, 'POST', '/api/v1/fees/schedules', {
      headers,
      body: JSON.stringify({
        name: `A11Y fees ${stamp}`,
        academicYearId: yearId,
        academicTermId: termId,
        classGroupId: classId,
        dueOn: '2026-11-15',
        items: [{ code: 'TUITION', description: 'Tuition', quantity: 1, unitPriceKobo: 1000000 }],
      }),
    });
    if (schedule.status !== 201) {
      throw new Error(
        `a11y seed schedule failed: ${schedule.status} ${schedule.body.slice(0, 200)}`,
      );
    }
    const scheduleId = (JSON.parse(schedule.body) as { schedule: { id: string } }).schedule.id;
    const activated = await loopbackRequest(
      school,
      'POST',
      `/api/v1/fees/schedules/${scheduleId}/activate`,
      { headers, body: '{}' },
    );
    if (activated.status !== 200) {
      throw new Error(`a11y activate schedule failed: ${activated.status}`);
    }
    const issued = await loopbackRequest(school, 'POST', '/api/v1/fees/invoices', {
      headers,
      body: JSON.stringify({ feeScheduleId: scheduleId }),
    });
    if (issued.status !== 201) {
      throw new Error(`a11y issue invoices failed: ${issued.status} ${issued.body.slice(0, 200)}`);
    }
    invoiceId =
      (JSON.parse(issued.body) as { invoices: Array<{ id: string }> }).invoices[0]?.id ?? null;
  });

  test('axe + keyboard on every authenticated school P0 list route', async ({ browser }) => {
    // Passed in 2.9 minutes on the 2026-11-10 run. Four minutes covers that
    // matrix; the old 7-minute cap let a stuck route sit for the whole budget.
    test.setTimeout(240_000);
    const ctx = await contextForOrigin(browser, school.origin);
    const page = await ctx.newPage();
    await loginAs(page, school);

    /** docs/08 critical journeys that must exercise skip/focus, not only axe. */
    const keyboardRequired = new Set([
      '/app',
      '/app/admissions',
      '/app/students',
      '/app/attendance',
      '/app/results',
      '/app/fees',
      '/app/portal',
      '/app/security/mfa',
    ]);

    for (const path of AUTHENTICATED_SCHOOL_A11Y_PATHS) {
      await page.goto(`${school.origin}${path}`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('main#main'), path).toBeVisible({ timeout: 20_000 });
      await expectNoSeriousAxeViolations(page, `school ${path}`);
      if (keyboardRequired.has(path)) {
        await expectAppShellKeyboardBasics(page, path);
      } else {
        await expect(page.getByRole('link', { name: 'Skip to content' })).toBeAttached();
      }
    }

    expect(studentId, 'seeded student id').toBeTruthy();
    await page.goto(`${school.origin}/app/students/${studentId}`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(page.locator('main#main')).toBeVisible({ timeout: 20_000 });
    await expectNoSeriousAxeViolations(page, 'student record');
    await expectAppShellKeyboardBasics(page, 'student record');

    expect(invoiceId, 'seeded invoice id').toBeTruthy();
    await page.goto(`${school.origin}/app/fees/invoices/${invoiceId}`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(page.locator('main#main')).toBeVisible({ timeout: 20_000 });
    await expectNoSeriousAxeViolations(page, 'invoice detail');
    await expectAppShellKeyboardBasics(page, 'invoice detail');

    await ctx.close();
  });

  test('MFA challenge form axe after password (before TOTP)', async ({ browser }) => {
    const ctx = await contextForOrigin(browser, school.origin);
    const page = await ctx.newPage();
    await page.goto(`${school.origin}/login?next=${encodeURIComponent('/app')}`);
    await fillPasswordLogin(page, school.email, school.password);
    const loginResponse = page.waitForResponse(
      (res) => res.url().includes('/api/v1/auth/login') && res.request().method() === 'POST',
      { timeout: 20_000 },
    );
    await signInButton(page).click();
    const res = await loginResponse;
    if (res.status() !== 200) {
      const detail = await res.text();
      throw new Error(
        `MFA password login HTTP ${res.status()} ${detail.slice(0, 300)} url=${res.url()}`,
      );
    }
    const body = (await res.json()) as { status?: string };
    expect(body.status).toBe('mfa_required');
    await expect(page.getByRole('textbox', { name: 'Authenticator code' })).toBeVisible({
      timeout: 15_000,
    });
    await expectNoSeriousAxeViolations(page, 'MFA challenge');
    // MFA step keeps focus in the challenge form; verify skip is operable (first-Tab order
    // is covered on the credentials login surface in the unauthenticated suite).
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).toBeAttached();
    await skip.focus();
    await expect(skip).toBeFocused();
    await skip.press('Enter');
    await expect(page.locator('main#main')).toBeFocused();
    await ctx.close();
  });

  test('authenticated /app orientation reflow + attendance portrait', async ({ browser }) => {
    const ctx = await contextForOrigin(browser, school.origin);
    const page = await ctx.newPage();
    await loginAs(page, school);

    for (const orient of A11Y_ORIENTATIONS) {
      await page.setViewportSize({ width: orient.width, height: orient.height });
      await page.goto(`${school.origin}/app`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('main#main')).toBeVisible();
      const overflow = await page.evaluate(() => {
        const doc = document.documentElement;
        return doc.scrollWidth - doc.clientWidth;
      });
      expect(overflow, `overflow at ${orient.name}`).toBeLessThanOrEqual(8);
      await expectNoSeriousAxeViolations(page, `/app ${orient.name}`);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${school.origin}/app/attendance`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('main#main')).toBeVisible();
    await expectNoSeriousAxeViolations(page, 'attendance portrait');
    await ctx.close();
  });
});
