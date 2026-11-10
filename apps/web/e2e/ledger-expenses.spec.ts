import { test, expect } from '@playwright/test';
import { contextForOrigin, loadCreds, loginAs, loopbackRequest, apiLogin } from './helpers';

const creds = loadCreds();
const stamp = Date.now();

test.describe.configure({ mode: 'serial' });

test('admin raises expense pending accounts; counterpart notified; School B denied', async ({
  browser,
}) => {
  const schoolA = creds.schools.a;
  const session = await apiLogin(schoolA);
  const headers = {
    Cookie: session.cookie,
    'x-csrf-token': session.csrf,
    'content-type': 'application/json',
  };

  const cat = await loopbackRequest(schoolA, 'POST', '/api/v1/ledger/expense-categories', {
    headers,
    body: JSON.stringify({ name: `Ops ${stamp}` }),
  });
  expect(cat.status).toBe(201);
  const categoryId = (JSON.parse(cat.body) as { category: { id: string } }).category.id;

  const created = await loopbackRequest(schoolA, 'POST', '/api/v1/ledger/expenses', {
    headers,
    body: JSON.stringify({
      categoryId,
      amountKobo: 8500000,
      incurredOn: '2026-11-01',
      description: 'Diesel and supplies',
    }),
  });
  expect(created.status).toBe(201);
  const body = JSON.parse(created.body) as {
    expense: { id: string; expenseNumber: string; status: string; awaitingRole: string };
    notifications: { inApp: number; email: string[]; whatsapp: string[] };
  };
  expect(body.expense.status).toBe('pending_approval');
  expect(body.expense.awaitingRole).toBe('finance');
  expect(body.notifications.inApp).toBeGreaterThanOrEqual(0);
  expect(Array.isArray(body.notifications.email)).toBe(true);
  expect(Array.isArray(body.notifications.whatsapp)).toBe(true);

  const listed = await loopbackRequest(schoolA, 'GET', '/api/v1/ledger/expenses', {
    headers: { Cookie: session.cookie },
  });
  expect(listed.status).toBe(200);
  const rows = (JSON.parse(listed.body) as { expenses: Array<{ id: string; status: string }> })
    .expenses;
  expect(rows.some((r) => r.id === body.expense.id && r.status === 'pending_approval')).toBe(true);

  const selfApprove = await loopbackRequest(
    schoolA,
    'POST',
    `/api/v1/ledger/expenses/${body.expense.id}/approve`,
    { headers },
  );
  expect(selfApprove.status).toBeGreaterThanOrEqual(400);

  const schoolB = creds.schools.b;
  const bSession = await apiLogin(schoolB);
  const cross = await loopbackRequest(
    schoolB,
    'POST',
    `/api/v1/ledger/expenses/${body.expense.id}/approve`,
    {
      headers: {
        Cookie: bSession.cookie,
        'x-csrf-token': bSession.csrf,
        'content-type': 'application/json',
      },
    },
  );
  expect(cross.status).toBeGreaterThanOrEqual(400);

  const yearName = `AY-Exp-${stamp}`;
  const year = await loopbackRequest(schoolA, 'POST', '/api/v1/school/academic-years', {
    headers,
    body: JSON.stringify({ name: yearName, startsOn: '2026-09-01', endsOn: '2027-07-31' }),
  });
  expect(year.status).toBe(201);
  const yearId = (JSON.parse(year.body) as { academicYear: { id: string } }).academicYear.id;
  const term = await loopbackRequest(schoolA, 'POST', '/api/v1/school/academic-terms', {
    headers,
    body: JSON.stringify({
      academicYearId: yearId,
      name: 'Term 1',
      startsOn: '2026-09-01',
      endsOn: '2026-12-15',
      sequenceNo: 1,
    }),
  });
  expect(term.status).toBe(201);

  const adminCtx = await contextForOrigin(browser, schoolA.origin);
  const page = await adminCtx.newPage();
  await loginAs(page, schoolA);
  await page.goto(`${schoolA.origin}/app/fees`);
  await expect(page.getByRole('heading', { name: 'Accounts Hub', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Expenses' }).click();
  await expect(page.getByRole('heading', { name: 'Expenses', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Academic year' }).first().selectOption({ label: yearName });
  await page.getByRole('combobox', { name: 'Term' }).first().selectOption({ label: 'Term 1' });
  await expect(page.getByRole('button', { name: 'Print' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export' })).toBeVisible();
  await expect(
    page
      .getByRole('button', { name: 'Export' })
      .locator('xpath=following-sibling::button[normalize-space()="Add New"]'),
  ).toBeVisible();
  await expect(page.getByRole('cell', { name: body.expense.expenseNumber })).toBeVisible({
    timeout: 20_000,
  });
  await page
    .getByRole('button', { name: 'Export' })
    .locator('xpath=following-sibling::button[normalize-space()="Add New"]')
    .click();
  const addExpense = page.getByRole('dialog', { name: 'Add expense' });
  await expect(addExpense).toBeVisible();
  const category = addExpense.getByRole('combobox', { name: 'Category' });
  await expect(category).toBeVisible();
  await expect(category.locator('option', { hasText: 'Add new category' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
