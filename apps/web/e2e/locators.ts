import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Shared Playwright locators for the current UI (L0).
 * Prefer roles/names; scope to the intended form or landmark so duplicate labels do not collide.
 */

/** Password sign-in form (school or platform). Distinct from the “Email link” tab form. */
export function passwordLoginForm(page: Page): Locator {
  return page.locator('form').filter({
    has: page.getByRole('button', { name: /^Sign in$/ }),
  });
}

export function emailTextbox(page: Page): Locator {
  return passwordLoginForm(page).getByRole('textbox', { name: 'Email' });
}

export function passwordField(page: Page): Locator {
  return passwordLoginForm(page).getByLabel('Password', { exact: true });
}

export function authenticatorCodeField(page: Page): Locator {
  return page.getByRole('textbox', { name: 'Authenticator code' });
}

export function signInButton(page: Page): Locator {
  return passwordLoginForm(page).getByRole('button', { name: /^Sign in$/ });
}

export function verifyMfaButton(page: Page): Locator {
  return page.getByRole('button', { name: /^Verify$/ });
}

/** Wait for the credentials step, select Password when the sign-in tabs exist, then fill. */
export async function fillPasswordLogin(
  page: Page,
  email: string,
  password: string,
): Promise<void> {
  await expect(page.getByRole('heading', { name: /^(Sign in|Platform sign-in)$/ })).toBeVisible();
  const passwordTab = page.getByRole('tab', { name: 'Password' });
  if ((await passwordTab.count()) > 0) {
    await passwordTab.click();
  }
  await expect(emailTextbox(page)).toBeVisible();
  await emailTextbox(page).fill(email);
  await expect(passwordField(page)).toBeVisible();
  await passwordField(page).fill(password);
}

export async function fillAuthenticatorCode(page: Page, code: string): Promise<void> {
  const field = authenticatorCodeField(page);
  await expect(field).toBeVisible();
  await field.fill(code);
}

/**
 * Public chrome: CMS home uses landmark “Primary” (Menu on narrow viewports);
 * remaining marketing routes use landmark “Marketing”.
 */
export async function openPublicNav(page: Page): Promise<Locator> {
  const menu = page.getByRole('button', { name: /^Menu$/ });
  if (await menu.isVisible()) {
    const expanded = await menu.getAttribute('aria-expanded');
    if (expanded !== 'true') {
      await menu.click();
    }
  }
  const nav = page.getByRole('navigation', { name: /^(Primary|Marketing)$/ });
  await expect(nav).toBeVisible();
  return nav;
}
