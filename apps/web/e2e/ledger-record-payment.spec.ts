import { test, expect } from '@playwright/test';
import { contextForOrigin, loadCreds, loginAs } from './helpers';

const creds = loadCreds();

test('Add New opens record-payment modal with student search', async ({ browser }) => {
  const schoolA = creds.schools.a;
  const adminCtx = await contextForOrigin(browser, schoolA.origin);
  const page = await adminCtx.newPage();
  await loginAs(page, schoolA);
  await page.goto(`${schoolA.origin}/app/fees`);
  await page.getByRole('button', { name: 'Add New' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Record payment' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Find the student, then record what they paid.')).toBeVisible();
  await expect(dialog.locator('#pay-student')).toBeVisible();
  await expect(dialog.locator('#pay-student')).toHaveAttribute(
    'placeholder',
    'Name or admission number',
  );
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
});
