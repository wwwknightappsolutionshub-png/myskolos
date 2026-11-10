import { test, expect } from '@playwright/test';
import { contextForOrigin, loadCreds, loginAs, loopbackRequest, apiLogin } from './helpers';

const creds = loadCreds();
const stamp = Date.now();
const givenName = `Ada${stamp}`;
const familyName = 'Okeke';
const guardianEmail = `chidi.${stamp}@example.test`;
const yearName = `AY-Adm-${stamp}`;

test.describe.configure({ mode: 'serial' });

async function seedYearGradeClass() {
  const session = await apiLogin(creds.schools.a);
  const year = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/school/academic-years', {
    headers: {
      Cookie: session.cookie,
      'x-csrf-token': session.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      name: yearName,
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
    }),
  });
  expect(year.status).toBe(201);
  const yearId = (JSON.parse(year.body) as { academicYear: { id: string } }).academicYear.id;
  const grade = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/school/grade-levels', {
    headers: {
      Cookie: session.cookie,
      'x-csrf-token': session.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      code: `G${String(stamp).slice(-4)}`,
      displayName: 'Admissions Grade',
      educationStage: 'JSS',
      sequenceNo: Number(String(stamp).slice(-5)),
    }),
  });
  expect(grade.status).toBe(201);
  const gradeId = (JSON.parse(grade.body) as { gradeLevel: { id: string } }).gradeLevel.id;
  const klass = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/school/classes', {
    headers: {
      Cookie: session.cookie,
      'x-csrf-token': session.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      academicYearId: yearId,
      gradeLevelId: gradeId,
      name: `ADM ${stamp}`,
    }),
  });
  expect(klass.status).toBe(201);
  return {
    session,
    yearId,
    classId: (JSON.parse(klass.body) as { class: { id: string } }).class.id,
  };
}

test('admin creates applicant, decides, enrols, and guardian persists after reload', async ({
  browser,
}) => {
  await seedYearGradeClass();
  const ctx = await contextForOrigin(browser, creds.schools.a.origin);
  const page = await ctx.newPage();
  await loginAs(page, creds.schools.a);
  await page.goto('/app/admissions');
  await expect(page.getByRole('heading', { name: 'Admissions' })).toBeVisible();

  await page
    .getByRole('region', { name: 'Pipeline' })
    .getByRole('button', { name: '+ New application' })
    .click();
  const createDialog = page.getByRole('dialog', { name: 'New application' });
  await expect(createDialog).toBeVisible();
  await createDialog.getByLabel('Academic year').selectOption({ label: yearName });
  await createDialog.getByLabel('Applicant given name', { exact: true }).fill(givenName);
  await createDialog.getByLabel('Applicant family name', { exact: true }).fill(familyName);
  await createDialog.getByLabel('Date of birth').fill('2015-04-12');
  await createDialog.getByLabel('Guardian given name').fill('Chidi');
  await createDialog.getByLabel('Guardian family name').fill('Okeke');
  await createDialog.getByLabel('Guardian email').fill(guardianEmail);
  await createDialog.getByRole('button', { name: /Create application/i }).click();
  await expect(page.getByText(/Application created/i)).toBeVisible({ timeout: 15_000 });
  const applicantRow = page.getByRole('row', { name: new RegExp(givenName) });
  await expect(applicantRow).toBeVisible();

  await applicantRow.click();
  const applicationDialog = page.getByRole('dialog', { name: /^APP-/ });
  await expect(applicationDialog).toBeVisible();
  await expect(applicationDialog.getByText(guardianEmail)).toBeVisible();
  await applicationDialog.getByRole('link', { name: 'Open full page' }).click();
  await expect(page.getByRole('button', { name: 'Offer place' })).toBeEnabled();

  await expect(async () => {
    const wait = page.waitForResponse(
      (res) => res.url().includes('/decision') && res.request().method() === 'POST',
      { timeout: 4_000 },
    );
    await page.getByRole('button', { name: 'Offer place' }).click();
    expect((await wait).status()).toBe(200);
  }).toPass({ timeout: 25_000 });
  await expect(page.locator('p').filter({ hasText: 'Status:' })).toContainText('offered');

  await expect(async () => {
    const wait = page.waitForResponse(
      (res) => res.url().includes('/decision') && res.request().method() === 'POST',
      { timeout: 4_000 },
    );
    await page.getByRole('button', { name: 'Record acceptance' }).click();
    expect((await wait).status()).toBe(200);
  }).toPass({ timeout: 25_000 });
  await expect(page.locator('p').filter({ hasText: 'Status:' })).toContainText('accepted');

  await expect(async () => {
    const wait = page.waitForResponse(
      (res) => res.url().includes('/enrol') && res.request().method() === 'POST',
      { timeout: 4_000 },
    );
    await page.getByRole('button', { name: 'Enrol student' }).click();
    expect((await wait).status()).toBe(201);
  }).toPass({ timeout: 25_000 });
  await expect(page.getByText(/Enrolled as STU-/i)).toBeVisible({ timeout: 15_000 });
  await page.getByRole('link', { name: /Open student profile/i }).click();
  await expect(page.locator('.ms-sdp-admission')).toHaveText(/STU-/i);
  await expect(page.getByRole('heading', { name: 'Student Bio' })).toBeVisible();
  await expect(async () => {
    await page.getByRole('tab', { name: 'Guardian Bio' }).click();
    await expect(page.getByRole('heading', { name: 'Guardian Bio' })).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 20_000 });
  await expect(page.getByText(guardianEmail)).toBeVisible();
  await expect(page.getByText(/Chidi/i).first()).toBeVisible();
  await expect(page.getByText(/not guardian portal access/i)).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Student Bio' })).toBeVisible();
  await expect(async () => {
    await page.getByRole('tab', { name: 'Guardian Bio' }).click();
    await expect(page.getByRole('heading', { name: 'Guardian Bio' })).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 20_000 });
  await expect(page.getByText(guardianEmail)).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.ms-sdp-admission')).toHaveText(/STU-/i);
  await ctx.close();
});

test('School B cannot see School A applicant or student', async () => {
  const sessionB = await apiLogin(creds.schools.b);
  const apps = await loopbackRequest(creds.schools.b, 'GET', '/api/v1/admissions/applications', {
    headers: { Cookie: sessionB.cookie },
  });
  expect(apps.status).toBe(200);
  const appBody = JSON.parse(apps.body) as {
    applications: Array<{ givenName: string }>;
  };
  expect(appBody.applications.some((a) => a.givenName === givenName)).toBe(false);

  const students = await loopbackRequest(creds.schools.b, 'GET', '/api/v1/students', {
    headers: { Cookie: sessionB.cookie },
  });
  expect(students.status).toBe(200);
  const stuBody = JSON.parse(students.body) as {
    students: Array<{ givenName: string }>;
  };
  expect(stuBody.students.some((s) => s.givenName === givenName)).toBe(false);
});

test('invalid application and repeated enrolment are rejected', async () => {
  const session = await apiLogin(creds.schools.a);
  const years = await loopbackRequest(creds.schools.a, 'GET', '/api/v1/school/academic-years', {
    headers: { Cookie: session.cookie },
  });
  const yearId = (
    JSON.parse(years.body) as { academicYears: Array<{ id: string; name: string }> }
  ).academicYears.find((y) => y.name === yearName)?.id;
  expect(yearId).toBeTruthy();

  const invalid = await loopbackRequest(
    creds.schools.a,
    'POST',
    '/api/v1/admissions/applications',
    {
      headers: {
        Cookie: session.cookie,
        'x-csrf-token': session.csrf,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        academicYearId: yearId,
        givenName: '',
        familyName: familyName,
        dateOfBirth: '2015-04-12',
        guardian: {
          givenName: 'Chidi',
          familyName: 'Okeke',
          relationship: 'father',
        },
      }),
    },
  );
  expect(invalid.status).toBeGreaterThanOrEqual(400);

  const list = await loopbackRequest(creds.schools.a, 'GET', '/api/v1/admissions/applications', {
    headers: { Cookie: session.cookie },
  });
  const app = (
    JSON.parse(list.body) as {
      applications: Array<{ id: string; givenName: string; status: string }>;
    }
  ).applications.find((a) => a.givenName === givenName);
  expect(app?.status).toBe('enrolled');

  const classes = await loopbackRequest(creds.schools.a, 'GET', '/api/v1/school/classes', {
    headers: { Cookie: session.cookie },
  });
  const classId = (JSON.parse(classes.body) as { classes: Array<{ id: string }> }).classes[0]?.id;
  const repeat = await loopbackRequest(
    creds.schools.a,
    'POST',
    `/api/v1/admissions/applications/${app!.id}/enrol`,
    {
      headers: {
        Cookie: session.cookie,
        'x-csrf-token': session.csrf,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ classGroupId: classId }),
    },
  );
  expect(repeat.status).toBeGreaterThanOrEqual(400);

  const noCsrf = await loopbackRequest(
    creds.schools.a,
    'POST',
    `/api/v1/admissions/applications/${app!.id}/enrol`,
    {
      headers: {
        Cookie: session.cookie,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ classGroupId: classId }),
    },
  );
  expect(noCsrf.status).toBe(403);
});
