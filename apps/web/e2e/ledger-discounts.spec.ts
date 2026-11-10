import { test, expect } from '@playwright/test';
import { contextForOrigin, loadCreds, loginAs, loopbackRequest, apiLogin } from './helpers';

const creds = loadCreds();
const stamp = Date.now();
const yearName = `AY-Disc-${stamp}`;
const termName = 'Term 1';
const className = `DISC A ${stamp}`;
const pupilGiven = `Disc${stamp}`;
const itemName = `First Term ${stamp}`;

test.describe.configure({ mode: 'serial' });

test('assign discount modal, named duration, audit create; School B denied', async ({
  browser,
}) => {
  const schoolA = creds.schools.a;
  const session = await apiLogin(schoolA);
  const headers = {
    Cookie: session.cookie,
    'x-csrf-token': session.csrf,
    'content-type': 'application/json',
  };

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
      name: termName,
      startsOn: '2026-09-01',
      endsOn: '2026-12-15',
      sequenceNo: 1,
    }),
  });
  expect(term.status).toBe(201);
  const termId = (JSON.parse(term.body) as { academicTerm: { id: string } }).academicTerm.id;

  const grade = await loopbackRequest(schoolA, 'POST', '/api/v1/school/grade-levels', {
    headers,
    body: JSON.stringify({
      code: `D${String(stamp).slice(-4)}`,
      displayName: 'Disc Grade',
      educationStage: 'JSS',
      sequenceNo: Number(String(stamp).slice(-5)),
    }),
  });
  expect(grade.status).toBe(201);
  const gradeId = (JSON.parse(grade.body) as { gradeLevel: { id: string } }).gradeLevel.id;

  const klass = await loopbackRequest(schoolA, 'POST', '/api/v1/school/classes', {
    headers,
    body: JSON.stringify({ academicYearId: yearId, gradeLevelId: gradeId, name: className }),
  });
  expect(klass.status).toBe(201);
  const classId = (JSON.parse(klass.body) as { class: { id: string } }).class.id;

  const created = await loopbackRequest(schoolA, 'POST', '/api/v1/students', {
    headers,
    body: JSON.stringify({
      academicYearId: yearId,
      classGroupId: classId,
      givenName: pupilGiven,
      familyName: 'Disc',
      dateOfBirth: '2014-03-02',
      guardian: {
        givenName: 'Guard',
        familyName: 'Disc',
        relationship: 'parent',
        email: `g.disc.${stamp}@example.test`,
      },
    }),
  });
  expect(created.status).toBe(201);
  const studentId = (JSON.parse(created.body) as { student: { id: string } }).student.id;

  const cat = await loopbackRequest(schoolA, 'POST', '/api/v1/ledger/categories', {
    headers,
    body: JSON.stringify({ name: `HubSeed ${stamp}` }),
  });
  expect(cat.status).toBe(201);
  const categoryId = (JSON.parse(cat.body) as { category: { id: string } }).category.id;

  const item = await loopbackRequest(schoolA, 'POST', '/api/v1/ledger/catalog-items', {
    headers,
    body: JSON.stringify({
      categoryId,
      name: itemName,
      amountKobo: 15000000,
    }),
  });
  expect(item.status).toBe(201);
  const itemId = (JSON.parse(item.body) as { item: { id: string } }).item.id;

  const createdRule = await loopbackRequest(schoolA, 'POST', '/api/v1/ledger/discount-rules', {
    headers,
    body: JSON.stringify({
      studentId,
      targetKind: 'item',
      feeCatalogItemId: itemId,
      kind: 'percent',
      basisValue: 50,
      durationKind: 'term',
      academicYearId: yearId,
      academicTermId: termId,
      reason: 'Scholarship',
    }),
  });
  expect(createdRule.status).toBe(201);
  const rule = JSON.parse(createdRule.body) as { rule: { id: string; status: string } };
  expect(rule.rule.status).toBe('pending_apply');

  const listed = await loopbackRequest(
    schoolA,
    'GET',
    `/api/v1/ledger/discount-rules?studentId=${studentId}`,
    { headers: { Cookie: session.cookie } },
  );
  expect(listed.status).toBe(200);
  const rows = (JSON.parse(listed.body) as { rules: Array<Record<string, unknown>> }).rules;
  expect(rows).toHaveLength(1);
  expect(rows[0]?.durationLabel).toBe(`Term — ${termName}`);
  expect(String(rows[0]?.durationLabel)).not.toMatch(
    /[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i,
  );
  expect(rows[0]?.itemName).toBe(itemName);
  expect(rows[0]?.kind).toBe('percent');

  const selfApprove = await loopbackRequest(
    schoolA,
    'POST',
    `/api/v1/ledger/discount-rules/${rule.rule.id}/approve`,
    { headers },
  );
  expect(selfApprove.status).toBeGreaterThanOrEqual(400);
  const selfApply = await loopbackRequest(
    schoolA,
    'POST',
    `/api/v1/ledger/discount-rules/${rule.rule.id}/apply`,
    { headers },
  );
  expect(selfApply.status).toBeGreaterThanOrEqual(400);

  const pendingOff = await loopbackRequest(
    schoolA,
    'POST',
    `/api/v1/ledger/discount-rules/${rule.rule.id}/deactivate`,
    { headers },
  );
  expect(pendingOff.status).toBeGreaterThanOrEqual(400);

  const lifetime = await loopbackRequest(schoolA, 'POST', '/api/v1/ledger/discount-rules', {
    headers,
    body: JSON.stringify({
      studentId,
      targetKind: 'category',
      feeCategoryId: categoryId,
      kind: 'waiver',
      durationKind: 'lifetime',
      reason: 'Staff child reduction',
    }),
  });
  expect(lifetime.status).toBe(201);

  const listed2 = await loopbackRequest(
    schoolA,
    'GET',
    `/api/v1/ledger/discount-rules?studentId=${studentId}`,
    { headers: { Cookie: session.cookie } },
  );
  const rows2 = (JSON.parse(listed2.body) as { rules: Array<{ durationLabel: string; kind: string }> })
    .rules;
  expect(rows2.some((r) => r.durationLabel === 'Lifetime' && r.kind === 'waiver')).toBe(true);

  const schoolB = creds.schools.b;
  const bSession = await apiLogin(schoolB);
  const cross = await loopbackRequest(schoolB, 'POST', '/api/v1/ledger/discount-rules', {
    headers: {
      Cookie: bSession.cookie,
      'x-csrf-token': bSession.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      studentId,
      targetKind: 'item',
      feeCatalogItemId: itemId,
      kind: 'percent',
      basisValue: 10,
      durationKind: 'lifetime',
      reason: 'Cross tenant',
    }),
  });
  expect(cross.status).toBeGreaterThanOrEqual(400);

  const adminCtx = await contextForOrigin(browser, schoolA.origin);
  const page = await adminCtx.newPage();
  await loginAs(page, schoolA);
  await page.goto(`${schoolA.origin}/app/fees`);
  await page.getByRole('button', { name: 'Discounts' }).click();
  await expect(page.getByRole('heading', { name: 'Discounts', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Academic year' }).first().selectOption({ label: yearName });
  await page.getByRole('combobox', { name: 'Term' }).first().selectOption({ label: termName });
  await page.getByRole('combobox', { name: 'Class' }).first().selectOption({ label: className });
  await page.locator('#discount-student').click();
  await expect(page.getByRole('option', { name: new RegExp(pupilGiven) })).toBeVisible();
  await page.locator('#discount-student').fill(pupilGiven);
  await page.getByRole('option', { name: new RegExp(pupilGiven) }).click();
  await expect(page.getByRole('cell', { name: 'Scholarship' })).toBeVisible();
  await expect(page.getByText(`Term — ${termName}`)).toBeVisible();
  await page.getByRole('button', { name: 'Assign discount' }).click();
  const dialog = page.getByRole('dialog', { name: /Assign discount/ });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Full waiver')).toBeVisible();
  await dialog.getByRole('radio', { name: 'Percentage' }).check();
  await expect(dialog.getByLabel('Discount (%)')).toBeVisible();
  await dialog.getByRole('radio', { name: 'Fixed amount' }).check();
  await expect(dialog.getByLabel('Amount (naira)')).toBeVisible();
  await dialog.getByRole('radio', { name: 'Single term' }).check();
  await expect(dialog.getByRole('combobox', { name: 'Academic year', exact: true })).toBeVisible();
  await expect(dialog.getByRole('combobox', { name: 'Term', exact: true })).toBeVisible();
  await dialog.getByRole('radio', { name: 'Full session' }).check();
  await expect(dialog.getByRole('combobox', { name: 'Academic year', exact: true })).toBeVisible();
  await expect(dialog.getByRole('combobox', { name: 'Term', exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
