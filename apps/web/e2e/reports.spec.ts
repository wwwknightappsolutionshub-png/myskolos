import { test, expect } from '@playwright/test';
import { contextForOrigin, loadCreds, loginAs, loopbackRequest, apiLogin } from './helpers';

test('admin opens Reports & Performance; enrolment is tenant-isolated', async ({ browser }) => {
  const creds = loadCreds();
  const schoolA = creds.schools.a;
  const schoolB = creds.schools.b;
  const stamp = Date.now();

  const session = await apiLogin(schoolA);
  const headers = {
    Cookie: session.cookie,
    'x-csrf-token': session.csrf,
    'content-type': 'application/json',
  };

  const year = await loopbackRequest(schoolA, 'POST', '/api/v1/school/academic-years', {
    headers,
    body: JSON.stringify({
      name: `RPT Browser ${stamp}`,
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
    }),
  });
  expect(year.status).toBe(201);
  const yearId = (JSON.parse(year.body) as { academicYear: { id: string } }).academicYear.id;
  const term = await loopbackRequest(schoolA, 'POST', '/api/v1/school/academic-terms', {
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
  const grade = await loopbackRequest(schoolA, 'POST', '/api/v1/school/grade-levels', {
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
  const klass = await loopbackRequest(schoolA, 'POST', '/api/v1/school/classes', {
    headers,
    body: JSON.stringify({
      academicYearId: yearId,
      gradeLevelId: gradeId,
      name: 'RPT Browser Class',
    }),
  });
  expect(klass.status).toBe(201);
  const classId = (JSON.parse(klass.body) as { class: { id: string } }).class.id;
  const student = await loopbackRequest(schoolA, 'POST', '/api/v1/students', {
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

  const adminCtx = await contextForOrigin(browser, schoolA.origin);
  const adminPage = await adminCtx.newPage();
  await loginAs(adminPage, schoolA);
  await adminPage.goto(`${schoolA.origin}/app/reports`);
  await expect(adminPage.locator('.ms-perf[data-hydrated="true"]')).toBeVisible({ timeout: 20_000 });
  await expect(adminPage.getByRole('heading', { name: 'Reports & Performance' })).toBeVisible();
  await expect(adminPage.getByRole('heading', { name: 'Recording completeness' })).toBeVisible();
  await adminPage.getByLabel('Year').selectOption({ label: `RPT Browser ${stamp}` });
  await adminPage.getByLabel('Term').selectOption({ label: `First Term ${stamp}` });
  await expect(adminPage.getByRole('heading', { name: 'Daily registers' })).toBeVisible({
    timeout: 20_000,
  });
  await adminPage.getByRole('tab', { name: 'Enrollments', exact: true }).click();
  await expect(adminPage.getByRole('heading', { name: 'Enrollments' })).toBeVisible();
  await expect(adminPage.getByText('RPT Browser Grade').first()).toBeVisible({ timeout: 20_000 });

  const downloadPromise = adminPage.waitForEvent('download');
  await adminPage.getByRole('button', { name: 'Export' }).click();
  await adminPage.getByRole('button', { name: 'CSV', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.csv$/i);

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
