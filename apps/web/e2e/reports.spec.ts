import { test, expect, type Page } from '@playwright/test';
import {
  contextForOrigin,
  loadCreds,
  loginAs,
  loopbackRequest,
  apiLogin,
  pickSelectMenu,
  type SchoolCred,
} from './helpers';

test.describe.configure({ mode: 'serial' });

const ADMIN_HUB_CARDS: Array<{ title: string; heading: string | RegExp }> = [
  { title: 'Recording completeness', heading: /Recording completeness/i },
  { title: 'Academic averages', heading: /Academic results/i },
  { title: 'Report cards', heading: /Report Cards/i },
  { title: 'Result snapshots', heading: /^Results$/ },
  { title: 'Attendance report', heading: /^Attendance$/ },
  { title: 'Class register', heading: /^Attendance$/ },
  { title: 'Enrolment counts', heading: /Enrollments/i },
  { title: 'Student directory', heading: /^Students$/ },
  { title: 'Behaviour incidents', heading: /^Behaviour$/ },
  { title: 'Accounts and ledger', heading: /Accounts Hub/i },
  { title: 'Payments', heading: /^Payments$/ },
  { title: 'Payroll', heading: /^Payroll$/ },
  { title: 'Staff directory', heading: /^Staff$/ },
  { title: 'Library', heading: /^Library$/ },
];

const ATTENDANCE_SUB_TABS = [
  'Overview',
  'By class',
  'By student',
  'Trends',
  'By subject',
  'Group',
  'Detail',
] as const;

async function openHubCard(page: Page, title: string) {
  const item = page.locator('.ms-hub-cards li').filter({ hasText: title });
  await item.getByRole('link', { name: 'Open report' }).click();
}

async function seedReportTerm(school: SchoolCred) {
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
      name: `RPT Browser ${stamp}`,
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
    }),
  });
  expect(year.status).toBe(201);
  const yearId = (JSON.parse(year.body) as { academicYear: { id: string } }).academicYear.id;
  const term = await loopbackRequest(school, 'POST', '/api/v1/school/academic-terms', {
    headers,
    body: JSON.stringify({
      academicYearId: yearId,
      name: `First Term ${stamp}`,
      startsOn: '2026-09-01',
      endsOn: '2026-12-15',
      sequenceNo: 1,
    }),
  });
  expect(term.status).toBe(201);
  const termId = (JSON.parse(term.body) as { academicTerm: { id: string } }).academicTerm.id;
  const grade = await loopbackRequest(school, 'POST', '/api/v1/school/grade-levels', {
    headers,
    body: JSON.stringify({
      code: `RB${String(stamp).slice(-4)}`,
      displayName: 'RPT Browser Grade',
      educationStage: 'PRIMARY',
      sequenceNo: 1000 + (stamp % 8000),
    }),
  });
  expect(grade.status).toBe(201);
  const gradeId = (JSON.parse(grade.body) as { gradeLevel: { id: string } }).gradeLevel.id;
  const klass = await loopbackRequest(school, 'POST', '/api/v1/school/classes', {
    headers,
    body: JSON.stringify({
      academicYearId: yearId,
      gradeLevelId: gradeId,
      name: 'RPT Browser Class',
    }),
  });
  expect(klass.status).toBe(201);
  const classId = (JSON.parse(klass.body) as { class: { id: string } }).class.id;
  const student = await loopbackRequest(school, 'POST', '/api/v1/students', {
    headers,
    body: JSON.stringify({
      givenName: 'Reporta',
      familyName: 'Browser',
      dateOfBirth: '2015-06-01',
      academicYearId: yearId,
      classGroupId: classId,
      guardian: {
        givenName: 'Guard',
        familyName: 'Browser',
        relationship: 'mother',
        email: `guard.rpt.browser.${stamp}@example.test`,
      },
    }),
  });
  expect(student.status).toBe(201);

  return {
    stamp,
    yearId,
    termId,
    yearName: `RPT Browser ${stamp}`,
    termName: `First Term ${stamp}`,
  };
}

test('admin Reports & Performance: hub cards, tabs, exports, custom builder, tenant isolation', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const creds = loadCreds();
  const schoolA = creds.schools.a;
  const schoolB = creds.schools.b;
  const { yearId, termId, yearName, termName } = await seedReportTerm(schoolA);

  const adminCtx = await contextForOrigin(browser, schoolA.origin);
  const adminPage = await adminCtx.newPage();
  await loginAs(adminPage, schoolA);
  await adminPage.goto(`${schoolA.origin}/app/reports`);
  await expect(adminPage.getByRole('heading', { name: 'Generate and open reports' })).toBeVisible();
  await expect(adminPage.locator('.ms-perf[data-hydrated="true"]')).toHaveCount(0);

  for (const card of ADMIN_HUB_CARDS) {
    await adminPage.goto(`${schoolA.origin}/app/reports`);
    await openHubCard(adminPage, card.title);
    await expect(adminPage.getByRole('heading', { name: card.heading }).first()).toBeVisible({
      timeout: 25_000,
    });
  }

  await adminPage.goto(`${schoolA.origin}/app/reports/performance?section=attendance`);
  await expect(adminPage.locator('.ms-perf[data-hydrated="true"]')).toBeVisible({ timeout: 20_000 });
  await pickSelectMenu(adminPage, 'Year', yearName);
  await pickSelectMenu(adminPage, 'Term', termName);

  const attTabs = adminPage.locator('.ms-att-tabs');
  for (const label of ATTENDANCE_SUB_TABS) {
    await attTabs.getByRole('tab', { name: label, exact: true }).click();
    await expect(attTabs.getByRole('tab', { name: label, exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  }

  await adminPage.goto(`${schoolA.origin}/app/reports/performance?section=enrolment`);
  await pickSelectMenu(adminPage, 'Year', yearName);
  await pickSelectMenu(adminPage, 'Term', termName);
  await expect(adminPage.getByRole('heading', { name: 'Enrollments' })).toBeVisible();
  await expect(adminPage.getByText('RPT Browser Grade').first()).toBeVisible({ timeout: 20_000 });

  const exportCsv = adminPage.waitForEvent('download');
  await adminPage.getByRole('button', { name: 'Export' }).click();
  await adminPage.getByRole('button', { name: 'CSV', exact: true }).click();
  const csv = await exportCsv;
  expect(csv.suggestedFilename()).toMatch(/\.csv$/i);

  const exportXls = adminPage.waitForEvent('download');
  await adminPage.getByRole('button', { name: 'Export' }).click();
  await adminPage.getByRole('button', { name: 'Excel (whole report)', exact: true }).click();
  const xls = await exportXls;
  expect(xls.suggestedFilename()).toMatch(/\.(xls|xlsx)$/i);

  const exportPdf = adminPage.waitForEvent('download');
  await adminPage.getByRole('button', { name: 'Export' }).click();
  await adminPage.getByRole('button', { name: 'PDF (whole report)', exact: true }).click();
  const pdf = await exportPdf;
  expect(pdf.suggestedFilename()).toMatch(/\.pdf$/i);

  await adminPage.getByRole('button', { name: 'Preview report' }).click();
  await expect(adminPage.locator('.ms-perf-custom-composer .ms-plat-table tbody tr').first()).toBeVisible({
    timeout: 20_000,
  });

  const sessionB = await apiLogin(schoolB);
  const crossLegacy = await loopbackRequest(
    schoolB,
    'GET',
    `/api/v1/reports/enrolment?academicYearId=${yearId}`,
    { headers: { Cookie: sessionB.cookie } },
  );
  expect(crossLegacy.status).toBe(200);
  const body = JSON.parse(crossLegacy.body) as {
    report: { rows: Array<{ givenName: string }> };
  };
  expect(body.report.rows.some((r) => r.givenName === 'Reporta')).toBe(false);

  const crossPerf = await loopbackRequest(
    schoolB,
    'GET',
    `/api/v1/performance/enrolment?academicTermId=${termId}`,
    { headers: { Cookie: sessionB.cookie } },
  );
  expect(crossPerf.status).toBe(403);

  await adminCtx.close();
});

test('teacher sees performance hub without finance payroll or custom builder', async ({ browser }) => {
  const creds = loadCreds();
  const schoolA = creds.schools.a;
  const ctx = await contextForOrigin(browser, schoolA.origin);
  const page = await ctx.newPage();
  await loginAs(page, creds.schools.aTeacher);
  await page.goto(`${schoolA.origin}/app/reports`);
  await expect(page.locator('.ms-perf[data-hydrated="true"]')).toHaveCount(0);
  await expect(page.locator('.ms-hub-cards li').filter({ hasText: 'Payroll' })).toHaveCount(0);
  await expect(page.locator('.ms-hub-cards li').filter({ hasText: 'Accounts and ledger' })).toHaveCount(0);
  await page.goto(`${schoolA.origin}/app/reports/performance?section=academic`);
  await expect(page.locator('.ms-perf[data-hydrated="true"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('region', { name: 'Custom report builder' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Academic', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Academic/i })).toBeVisible({ timeout: 20_000 });
  await ctx.close();
});

test('bursar sees finance hub cards only', async ({ browser }) => {
  const creds = loadCreds();
  const schoolA = creds.schools.a;
  const ctx = await contextForOrigin(browser, schoolA.origin);
  const page = await ctx.newPage();
  await loginAs(page, creds.schools.aBursar);
  await page.goto(`${schoolA.origin}/app/reports`);
  await expect(page.locator('.ms-perf')).toHaveCount(0);
  await expect(page.locator('.ms-hub-cards li')).toHaveCount(3);
  await openHubCard(page, 'Payments');
  await expect(page.getByRole('heading', { name: /^Payments$/ })).toBeVisible({ timeout: 20_000 });
  await ctx.close();
});

test('librarian and health officer see scoped hub cards', async ({ browser }) => {
  const creds = loadCreds();
  const schoolA = creds.schools.a;

  const libCtx = await contextForOrigin(browser, schoolA.origin);
  const libPage = await libCtx.newPage();
  await loginAs(libPage, creds.schools.aLibrarian);
  await libPage.goto(`${schoolA.origin}/app/reports`);
  await expect(libPage.locator('.ms-perf')).toHaveCount(0);
  await expect(libPage.locator('.ms-hub-cards li')).toHaveCount(1);
  await openHubCard(libPage, 'Library');
  await expect(libPage.getByRole('heading', { name: /^Library$/ })).toBeVisible({ timeout: 20_000 });
  await libCtx.close();

  const healthCtx = await contextForOrigin(browser, schoolA.origin);
  const healthPage = await healthCtx.newPage();
  await loginAs(healthPage, creds.schools.aHealthOfficer);
  await healthPage.goto(`${schoolA.origin}/app/reports`);
  await expect(healthPage.locator('.ms-perf')).toHaveCount(0);
  await expect(healthPage.locator('.ms-hub-cards li')).toHaveCount(1);
  await openHubCard(healthPage, 'Behaviour incidents');
  await expect(healthPage.getByRole('heading', { name: /^Behaviour$/ })).toBeVisible({
    timeout: 20_000,
  });
  await healthCtx.close();
});

test('parent is refused Reports & Performance', async ({ browser }) => {
  const creds = loadCreds();
  const schoolA = creds.schools.a;
  const ctx = await contextForOrigin(browser, schoolA.origin);
  const page = await ctx.newPage();
  await loginAs(page, creds.schools.aParent);
  await page.goto(`${schoolA.origin}/app/reports`);
  await expect(page.locator('.ms-hub')).toHaveCount(0);
  await expect(page.locator('.ms-perf')).toHaveCount(0);
  await expect(page.getByText(/Reports require a school administrator or teacher/i)).toBeVisible();
  await ctx.close();
});