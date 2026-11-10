import { test, expect } from '@playwright/test';
import { contextForOrigin, loadCreds, loginAs, loopbackRequest, apiLogin } from './helpers';

const creds = loadCreds();
const stamp = Date.now();
const yearName = `AY-Fee-${stamp}`;
const className = `FEE A ${stamp}`;
const pupilGiven = `Bola${stamp}`;
const scheduleName = `Term fees ${stamp}`;

test.describe.configure({ mode: 'serial' });

async function seed() {
  const session = await apiLogin(creds.schools.a);
  const headers = {
    Cookie: session.cookie,
    'x-csrf-token': session.csrf,
    'content-type': 'application/json',
  };
  const year = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/school/academic-years', {
    headers,
    body: JSON.stringify({ name: yearName, startsOn: '2026-09-01', endsOn: '2027-07-31' }),
  });
  expect(year.status).toBe(201);
  const yearId = (JSON.parse(year.body) as { academicYear: { id: string } }).academicYear.id;
  const term = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/school/academic-terms', {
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
  const grade = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/school/grade-levels', {
    headers,
    body: JSON.stringify({
      code: `F${String(stamp).slice(-4)}`,
      displayName: 'Fee Grade',
      educationStage: 'JSS',
      sequenceNo: Number(String(stamp).slice(-5)),
    }),
  });
  expect(grade.status).toBe(201);
  const gradeId = (JSON.parse(grade.body) as { gradeLevel: { id: string } }).gradeLevel.id;
  const klass = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/school/classes', {
    headers,
    body: JSON.stringify({ academicYearId: yearId, gradeLevelId: gradeId, name: className }),
  });
  expect(klass.status).toBe(201);
  const classId = (JSON.parse(klass.body) as { class: { id: string } }).class.id;
  const created = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/students', {
    headers,
    body: JSON.stringify({
      academicYearId: yearId,
      classGroupId: classId,
      givenName: pupilGiven,
      familyName: 'Fee',
      dateOfBirth: '2014-03-02',
      guardian: {
        givenName: 'Guard',
        familyName: 'Fee',
        relationship: 'parent',
        email: `g.fee.${stamp}@example.test`,
      },
    }),
  });
  expect(created.status).toBe(201);
  return { yearId };
}

test('admin configures fees, invoices, partial then full payment; School B denied', async ({
  browser,
}) => {
  await seed();
  const adminCtx = await contextForOrigin(browser, creds.schools.a.origin);
  const page = await adminCtx.newPage();
  await loginAs(page, creds.schools.a);
  await page.goto('/app/fees');
  await expect(page.getByRole('heading', { name: 'Accounts Hub', exact: true })).toBeVisible();
  const yearFilter = page.getByRole('combobox', { name: 'Academic year' }).first();
  await expect(yearFilter).toBeVisible();
  await expect(yearFilter.locator('option', { hasText: yearName })).toHaveCount(1, {
    timeout: 20_000,
  });
  await yearFilter.selectOption({ label: yearName });
  const termFilter = page.getByRole('combobox', { name: 'Term' }).first();
  await expect(termFilter.locator('option', { hasText: 'Term 1' })).toHaveCount(1);
  await termFilter.selectOption({ label: 'Term 1' });

  await page.getByRole('button', { name: 'Fee catalog' }).click();
  await expect(page.getByRole('heading', { name: 'Fee catalog', exact: true })).toBeVisible();
  await page.getByLabel('New category').fill(scheduleName);
  await page.getByRole('button', { name: 'Save category' }).click();
  await expect(page.getByRole('button', { name: scheduleName })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByLabel('Item name')).toBeVisible();
  await page.getByLabel('Item name').fill('Tuition');
  await page.getByLabel('Amount (naira)').fill('10000.00');
  await page.getByRole('button', { name: 'Add item' }).click();
  await expect(page.getByText('Tuition').first()).toBeVisible({ timeout: 15_000 });

  await page.getByRole('button', { name: 'Invoices' }).click();
  await expect(page.getByRole('heading', { name: 'Invoices', exact: true })).toBeVisible();
  const classFilter = page.locator('#ledger-filter-class');
  await expect(classFilter.locator('option', { hasText: className })).toHaveCount(1, {
    timeout: 20_000,
  });
  await classFilter.selectOption({ label: className });
  await page.getByRole('button', { name: 'Preview invoices' }).click();
  await expect(page.getByText(/Would create/)).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Confirm generate' }).click();
  await expect(page.getByRole('link', { name: /INV-/ })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('link', { name: /INV-/ }).click();
  await expect(page.getByRole('heading', { name: /INV-/ }).first()).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByText(/₦10,?000\.00/).first()).toBeVisible();
  await expect(page.locator('.ms-led-dock[data-hydrated="true"]')).toBeVisible();
  await page.getByLabel('Amount (NGN)', { exact: true }).fill('4000.00');
  await page.getByLabel('Method').selectOption('cash');
  await page.getByRole('button', { name: /Record payment/i }).click();
  await expect(page.getByText(/Staff-recorded cash payment/i)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/₦6,?000\.00/).first()).toBeVisible();
  await page.getByLabel('Amount (NGN)', { exact: true }).fill('6000.00');
  await page.getByLabel('Method').selectOption('cash');
  await page.getByRole('button', { name: /Record payment/i }).click();
  await expect(page.getByText(/paid/i).first()).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(page.getByText(/₦0.00/).first()).toBeVisible();
  await expect(page.getByText(/RCP-/i).first()).toBeVisible();

  const sessionA = await apiLogin(creds.schools.a);
  const list = await loopbackRequest(creds.schools.a, 'GET', '/api/v1/fees/invoices', {
    headers: { Cookie: sessionA.cookie },
  });
  expect(list.status).toBe(200);
  const invoice = (JSON.parse(list.body) as { invoices: Array<{ id: string; studentId: string }> })
    .invoices[0];
  expect(invoice).toBeTruthy();

  const sessionB = await apiLogin(creds.schools.b);
  const isolated = await loopbackRequest(
    creds.schools.b,
    'GET',
    `/api/v1/fees/invoices/${invoice!.id}`,
    { headers: { Cookie: sessionB.cookie } },
  );
  expect(isolated.status).toBe(403);

  const over = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/payments', {
    headers: {
      Cookie: sessionA.cookie,
      'x-csrf-token': sessionA.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      studentId: invoice!.studentId,
      amountKobo: 1,
      method: 'cash',
      paidOn: '2026-10-26',
      idempotencyKey: `over-${stamp}`,
      allocations: [{ invoiceId: invoice!.id, amountKobo: 1 }],
    }),
  });
  expect(over.status).toBe(403);
  await adminCtx.close();
});
