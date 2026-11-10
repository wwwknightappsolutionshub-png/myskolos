import { test, expect } from '@playwright/test';
import { contextForOrigin, loadCreds, loginAs, loopbackRequest, apiLogin } from './helpers';

const creds = loadCreds();
const stamp = Date.now();
const familyName = `Pay${stamp}`;

test.describe.configure({ mode: 'serial' });

test('admin creates payroll from Start new; teacher cannot see other staff', async ({
  browser,
}) => {
  const adminCtx = await contextForOrigin(browser, creds.schools.a.origin);
  const page = await adminCtx.newPage();
  await loginAs(page, creds.schools.a);
  await page.goto('/app/staff');
  await expect(page.getByRole('heading', { name: 'Staff', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add HR profile' }).click();
  await expect(page.getByRole('heading', { name: 'Add an HR profile' })).toBeVisible();
  await page.getByLabel('Given name').fill('Ada');
  await page.getByLabel('Family name').fill(familyName);
  await page.getByLabel('Job title').fill('Teacher');
  await page.getByLabel('Department').fill('Science');
  await page.getByRole('button', { name: 'Create staff' }).click();
  await expect(page.getByText(/HR profile .+ saved/i)).toBeVisible({ timeout: 15_000 });

  await page.goto('/app/payroll');
  await expect(page.getByRole('heading', { name: 'Payroll', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start new' })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Periods/i })).toBeVisible();
  await page.getByRole('button', { name: 'Start new' }).click();
  await expect(page.getByRole('heading', { name: 'Create New Payroll' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Staff' }).fill(familyName);
  await expect(page.getByRole('option', { name: new RegExp(familyName) })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole('option', { name: new RegExp(familyName) }).click();
  await page.getByLabel('Gross salary').fill('50000');
  await page.getByLabel('Deductions', { exact: true }).fill('1000');
  await page.getByLabel('Description', { exact: true }).fill('Cooperative deduction');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByText(/Payroll created and approved/i)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(`Ada ${familyName}`)).toBeVisible();
  await expect(page.getByText('Approved').first()).toBeVisible();

  const sessionA = await apiLogin(creds.schools.a);
  const entries = await loopbackRequest(creds.schools.a, 'GET', '/api/v1/payroll/entries', {
    headers: { Cookie: sessionA.cookie },
  });
  expect(entries.status).toBe(200);
  const mine = (
    JSON.parse(entries.body) as { entries: Array<{ id: string; payrollRunId: string }> }
  ).entries[0];
  expect(mine).toBeTruthy();

  const sessionB = await apiLogin(creds.schools.b);
  const isolated = await loopbackRequest(creds.schools.b, 'GET', '/api/v1/payroll/entries', {
    headers: { Cookie: sessionB.cookie },
  });
  expect(isolated.status).toBe(200);
  const other = JSON.parse(isolated.body) as { entries: Array<{ id: string }> };
  expect(other.entries.some((e) => e.id === mine!.id)).toBeFalsy();

  const teacherCtx = await contextForOrigin(browser, creds.schools.a.origin);
  const teacherPage = await teacherCtx.newPage();
  await loginAs(teacherPage, creds.schools.aTeacher);
  await teacherPage.goto('/app/payroll');
  await expect(teacherPage.getByRole('heading', { name: 'Payslip', exact: true })).toBeVisible();
  await expect(teacherPage.getByRole('button', { name: 'Start new' })).toHaveCount(0);
  await expect(teacherPage.getByText(`Ada ${familyName}`)).toHaveCount(0);
  const teacherSession = await apiLogin(creds.schools.aTeacher);
  const teacherApi = await loopbackRequest(
    creds.schools.aTeacher,
    'GET',
    `/api/v1/payroll/runs/${mine!.payrollRunId}`,
    { headers: { Cookie: teacherSession.cookie } },
  );
  expect(teacherApi.status).toBe(403);
  const teacherEntries = await loopbackRequest(
    creds.schools.aTeacher,
    'GET',
    '/api/v1/payroll/entries',
    { headers: { Cookie: teacherSession.cookie } },
  );
  expect(teacherEntries.status).toBe(200);
  const teacherBody = JSON.parse(teacherEntries.body) as { entries: Array<{ staffName: string }> };
  expect(teacherBody.entries.some((e) => e.staffName.includes(familyName))).toBeFalsy();
  await teacherCtx.close();
  await adminCtx.close();
});
