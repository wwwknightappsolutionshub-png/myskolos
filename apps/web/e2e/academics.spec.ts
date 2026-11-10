import { test, expect } from '@playwright/test';
import { contextForOrigin, loadCreds, loginAs, loopbackRequest, apiLogin } from './helpers';

const creds = loadCreds();
const yearName = `AY-Browser-${Date.now()}`;
const termName = `BrowserTerm-${Date.now().toString().slice(-6)}`;
const subjectCode = `BRW${Date.now().toString().slice(-6)}`;

test.describe.configure({ mode: 'serial' });

test('school admin can create academic year; persists after reload', async ({ browser }) => {
  const ctx = await contextForOrigin(browser, creds.schools.a.origin);
  const page = await ctx.newPage();
  await loginAs(page, creds.schools.a);
  await page.goto('/app/academics');
  await expect(page.getByRole('heading', { name: 'Academics' })).toBeVisible();

  const yearSection = page.locator('section').filter({
    has: page.getByRole('heading', { name: 'Academic years' }),
  });
  await yearSection.getByRole('button', { name: '+ Add' }).click();
  const yearDialog = page.getByRole('dialog', { name: 'Add academic year' });
  await yearDialog.getByLabel('Label').fill(yearName);
  await yearDialog.getByLabel('Starts').fill('2026-09-01');
  await yearDialog.getByLabel('Ends').fill('2027-07-31');
  await yearDialog.getByRole('button', { name: /Create year/i }).click();
  await expect(page.getByText(/Academic year created/i)).toBeVisible({ timeout: 15_000 });
  await expect(yearSection.getByRole('row').filter({ hasText: yearName })).toBeVisible();

  await page.reload();
  await expect(
    page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Academic years' }) })
      .getByRole('row')
      .filter({ hasText: yearName }),
  ).toBeVisible({ timeout: 15_000 });
  await ctx.close();
});

test('School B cannot see School A academic year via API', async () => {
  const sessionB = await apiLogin(creds.schools.b);
  const res = await loopbackRequest(creds.schools.b, 'GET', '/api/v1/school/academic-years', {
    headers: { Cookie: sessionB.cookie },
  });
  expect(res.status).toBe(200);
  const body = JSON.parse(res.body) as { academicYears: Array<{ name: string }> };
  expect(body.academicYears.some((y) => y.name === yearName)).toBe(false);
});

test('invalid date range rejected with CSRF-protected POST', async () => {
  const session = await apiLogin(creds.schools.a);
  const res = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/school/academic-years', {
    headers: {
      Cookie: session.cookie,
      'x-csrf-token': session.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      name: `Bad-${Date.now()}`,
      startsOn: '2027-01-01',
      endsOn: '2026-01-01',
    }),
  });
  expect(res.status).toBeGreaterThanOrEqual(400);
});

test('admin can create term, subject and class offering; persists after reload', async ({
  browser,
}) => {
  const ctx = await contextForOrigin(browser, creds.schools.a.origin);
  const page = await ctx.newPage();
  await loginAs(page, creds.schools.a);
  await page.goto('/app/academics');
  await expect(page.getByRole('heading', { name: 'Academics' })).toBeVisible();

  const termSection = page.locator('section').filter({
    has: page.getByRole('heading', { name: 'Terms', exact: true }),
  });
  await termSection.getByRole('button', { name: '+ Add' }).click();
  const termDialog = page.getByRole('dialog', { name: 'Add term' });
  await termDialog.getByLabel('Label').fill(termName);
  await termDialog.getByLabel('Starts').fill('2026-09-01');
  await termDialog.getByLabel('Ends').fill('2026-12-15');
  await termDialog.getByLabel('Sequence').fill('1');
  await termDialog.getByRole('button', { name: /Create term/i }).click();
  await expect(page.getByText(/Term created/i)).toBeVisible({ timeout: 15_000 });
  await expect(termSection.getByRole('row').filter({ hasText: termName })).toBeVisible();

  await page.getByRole('tab', { name: 'Structure' }).click();
  const classSection = page.locator('section').filter({
    has: page.getByRole('heading', { name: 'Class Arms' }),
  });
  await expect(classSection.getByRole('button', { name: 'Add year class' })).toBeEnabled();
  await classSection.getByRole('button', { name: 'Add year class' }).click();
  const classDialog = page.getByRole('dialog', { name: 'Add year class' });
  await classDialog.getByLabel('Class name').fill(`Browser class ${termName}`);
  await classDialog.getByRole('button', { name: /Create year class/i }).click();
  await expect(page.getByText(/Class created/i)).toBeVisible({ timeout: 15_000 });

  await page.getByRole('tab', { name: 'Subjects' }).click();
  const subjectSection = page.locator('section').filter({
    has: page.getByRole('heading', { name: 'Catalogue' }),
  });
  await subjectSection.getByRole('button', { name: 'Add' }).click();
  await subjectSection.getByLabel('Code').fill(subjectCode);
  await subjectSection.getByLabel('Name').fill('Browser English');
  await subjectSection.getByRole('button', { name: /Create subject/i }).click();
  await expect(page.getByText(/Subject created/i)).toBeVisible({ timeout: 15_000 });
  await expect(subjectSection.getByRole('listitem').filter({ hasText: subjectCode })).toBeVisible();

  const board = page.locator('section').filter({
    has: page.getByRole('heading', { name: 'Class–subject board' }),
  });
  const addSubject = board.getByLabel(/Add subject to/i).first();
  await addSubject.selectOption({ label: `${subjectCode} — Browser English` });
  await expect(page.getByText(/Subject assigned to class/i)).toBeVisible({ timeout: 15_000 });
  await expect(board.locator('.ms-acad-kanban-card').filter({ hasText: subjectCode })).toBeVisible();

  await page.reload();
  await page.getByRole('tab', { name: 'Calendar' }).click();
  await expect(
    page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Terms', exact: true }) })
      .getByRole('row')
      .filter({ hasText: termName }),
  ).toBeVisible({ timeout: 15_000 });
  await page.getByRole('tab', { name: 'Subjects' }).click();
  await expect(
    page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Catalogue' }) })
      .getByRole('listitem')
      .filter({ hasText: subjectCode }),
  ).toBeVisible();
  await ctx.close();
});

test('School B cannot see School A terms or subjects', async () => {
  const sessionB = await apiLogin(creds.schools.b);
  const terms = await loopbackRequest(creds.schools.b, 'GET', '/api/v1/school/academic-terms', {
    headers: { Cookie: sessionB.cookie },
  });
  expect(terms.status).toBe(200);
  const termBody = JSON.parse(terms.body) as { academicTerms: Array<{ name: string }> };
  expect(termBody.academicTerms.some((t) => t.name === termName)).toBe(false);

  const subjects = await loopbackRequest(creds.schools.b, 'GET', '/api/v1/school/subjects', {
    headers: { Cookie: sessionB.cookie },
  });
  expect(subjects.status).toBe(200);
  const subBody = JSON.parse(subjects.body) as { subjects: Array<{ code: string }> };
  expect(subBody.subjects.some((s) => s.code === subjectCode)).toBe(false);
});

test('academic term POST without CSRF is rejected', async () => {
  const session = await apiLogin(creds.schools.a);
  const years = await loopbackRequest(creds.schools.a, 'GET', '/api/v1/school/academic-years', {
    headers: { Cookie: session.cookie },
  });
  const yearId = (JSON.parse(years.body) as { academicYears: Array<{ id: string }> })
    .academicYears[0]?.id;
  expect(yearId).toBeTruthy();
  const res = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/school/academic-terms', {
    headers: {
      Cookie: session.cookie,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      academicYearId: yearId,
      name: 'NoCsrfTerm',
      startsOn: '2027-01-01',
      endsOn: '2027-03-31',
      sequenceNo: 8,
    }),
  });
  expect(res.status).toBe(403);
});

test('academic year POST without CSRF is rejected', async () => {
  const session = await apiLogin(creds.schools.a);
  const res = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/school/academic-years', {
    headers: {
      Cookie: session.cookie,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      name: `NoCsrf-${Date.now()}`,
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
    }),
  });
  expect(res.status).toBe(403);
});
