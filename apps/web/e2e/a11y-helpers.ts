import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/** WCAG 2.2 AA tags supported by axe-core for automated checks. */
export const WCAG_22_AA_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] as const;

export async function expectNoSeriousAxeViolations(page: Page, contextLabel: string) {
  const results = await new AxeBuilder({ page }).withTags([...WCAG_22_AA_TAGS]).analyze();

  const serious = results.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious',
  );

  if (serious.length > 0) {
    const detail = serious
      .map((v) => {
        const nodes = v.nodes
          .slice(0, 5)
          .map((n) => `  - ${n.target.join(' ')}: ${n.failureSummary}`)
          .join('\n');
        return `${v.id} (${v.impact}): ${v.help}\n${nodes}`;
      })
      .join('\n\n');
    expect(serious, `Axe serious/critical on ${contextLabel}:\n${detail}`).toEqual([]);
  }

  return results;
}

export const MARKETING_A11Y_PATHS = [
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

/**
 * Authenticated school list/home routes required by docs/08 critical journeys +
 * docs/29 Stage-1 route inventory for P0 modules (implemented pages only).
 * Detail routes that need IDs are covered separately after seeding.
 */
export const AUTHENTICATED_SCHOOL_A11Y_PATHS = [
  '/app',
  '/app/setup',
  '/app/academics',
  '/app/admissions',
  '/app/students',
  '/app/attendance',
  '/app/assignments',
  '/app/assessments',
  '/app/results',
  '/app/fees',
  '/app/staff',
  '/app/payroll',
  '/app/announcements',
  '/app/portal',
  '/app/documents',
  '/app/imports',
  '/app/reports',
  '/app/security/mfa',
] as const;

/** Canonical responsive sample widths from docs/08 and docs/23. */
export const A11Y_VIEWPORTS = [
  { name: 'phone-320', width: 320, height: 640 },
  { name: 'phone-360', width: 360, height: 740 },
  { name: 'phone-390', width: 390, height: 844 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'laptop-1024', width: 1024, height: 768 },
  { name: 'desktop-1280', width: 1280, height: 800 },
] as const;

/** Portrait/landscape orientation samples from docs/08 matrix (narrow + tablet). */
export const A11Y_ORIENTATIONS = [
  { name: 'phone-portrait', width: 390, height: 844 },
  { name: 'phone-landscape', width: 844, height: 390 },
  { name: 'tablet-portrait', width: 768, height: 1024 },
  { name: 'tablet-landscape', width: 1024, height: 768 },
] as const;

export async function expectAppShellKeyboardBasics(page: Page, contextLabel: string) {
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip, `${contextLabel}: skip link`).toBeAttached();
  await expect(page.locator('main#main'), `${contextLabel}: main landmark`).toBeVisible();
  await page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    active?.blur();
  });
  await page.keyboard.press('Tab');
  await expect(skip, `${contextLabel}: skip focused on first Tab`).toBeFocused();
  await skip.press('Enter');
  await expect(page.locator('main#main'), `${contextLabel}: main focused after skip`).toBeFocused();
}
