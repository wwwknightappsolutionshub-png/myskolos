import { test, expect } from '@playwright/test';
import { contextForOrigin, loadCreds, loginAs, loopbackRequest, apiLogin } from './helpers';

const creds = loadCreds();
const stamp = Date.now();
const yearName = `AY-Asg-${stamp}`;
const classAName = `FT A ${stamp}`;
const classBName = `FT B ${stamp}`;
const date = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Lagos',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());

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
  const grade = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/school/grade-levels', {
    headers,
    body: JSON.stringify({
      code: `F${String(stamp).slice(-4)}`,
      displayName: 'Form Grade',
      educationStage: 'JSS',
      sequenceNo: Number(String(stamp).slice(-5)),
    }),
  });
  expect(grade.status).toBe(201);
  const gradeId = (JSON.parse(grade.body) as { gradeLevel: { id: string } }).gradeLevel.id;
  const classA = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/school/classes', {
    headers,
    body: JSON.stringify({ academicYearId: yearId, gradeLevelId: gradeId, name: classAName }),
  });
  const classB = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/school/classes', {
    headers,
    body: JSON.stringify({ academicYearId: yearId, gradeLevelId: gradeId, name: classBName }),
  });
  expect(classA.status).toBe(201);
  expect(classB.status).toBe(201);
  const classAId = (JSON.parse(classA.body) as { class: { id: string } }).class.id;
  const classBId = (JSON.parse(classB.body) as { class: { id: string } }).class.id;
  const subject = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/school/subjects', {
    headers,
    body: JSON.stringify({ code: `S${String(stamp).slice(-4)}`, name: 'Mathematics' }),
  });
  expect(subject.status).toBe(201);
  const subjectId = (JSON.parse(subject.body) as { subject: { id: string } }).subject.id;
  const offering = await loopbackRequest(
    creds.schools.a,
    'POST',
    '/api/v1/school/class-subject-offerings',
    {
      headers,
      body: JSON.stringify({ classGroupId: classAId, subjectId }),
    },
  );
  expect(offering.status).toBe(201);
  const created = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/students', {
    headers,
    body: JSON.stringify({
      academicYearId: yearId,
      classGroupId: classAId,
      givenName: `Ife${stamp}`,
      familyName: 'Asg',
      dateOfBirth: '2015-04-12',
      guardian: {
        givenName: 'Guard',
        familyName: 'Asg',
        relationship: 'parent',
        email: `g.asg.${stamp}@example.test`,
      },
    }),
  });
  expect(created.status).toBe(201);
  const staffList = await loopbackRequest(creds.schools.a, 'GET', '/api/v1/staff', {
    headers: { Cookie: session.cookie },
  });
  expect(staffList.status).toBe(200);
  const teacherAccount = (
    JSON.parse(staffList.body) as {
      teacherAccounts: Array<{ email: string; staffProfileId: string | null }>;
    }
  ).teacherAccounts.find((a) => a.email === creds.schools.aTeacher.email);
  return {
    session,
    classAId,
    classBId,
    hasStaff: Boolean(teacherAccount?.staffProfileId),
  };
}

test('admin assigns form teacher; teacher marks assigned class only; ending revokes access', async ({
  browser,
}) => {
  const seeded = await seed();
  const adminCtx = await contextForOrigin(browser, creds.schools.a.origin);
  const adminPage = await adminCtx.newPage();
  await loginAs(adminPage, creds.schools.a);
  await adminPage.goto('/app/assignments');
  await expect(adminPage.getByRole('heading', { name: 'Assignments', exact: true })).toBeVisible();
  if (!seeded.hasStaff) {
    await adminPage.getByRole('tab', { name: 'Staff foundation' }).click();
    await adminPage.getByLabel('Given name').fill('Ada');
    await adminPage.getByLabel('Family name').fill('Form');
    const teacherSelect = adminPage.getByLabel('Teacher account');
    const teacherAccountValue = await teacherSelect.locator('option').evaluateAll((opts, email) => {
      const match = opts.find((opt) => (opt.textContent ?? '').includes(email));
      return match instanceof HTMLOptionElement ? match.value : '';
    }, creds.schools.aTeacher.email);
    expect(teacherAccountValue).toBeTruthy();
    await teacherSelect.selectOption(teacherAccountValue);
    await adminPage.getByRole('button', { name: /Create staff/i }).click();
    await expect(adminPage.getByText(/Staff record saved/i)).toBeVisible({ timeout: 15_000 });
    await adminPage.getByRole('tab', { name: 'Form teachers' }).click();
  }

  await adminPage.getByRole('button', { name: /Assign form teacher/i }).click();
  const formDialog = adminPage.getByRole('dialog', { name: /Assign form teacher/i });
  await expect(formDialog).toBeVisible();
  await formDialog.getByLabel(/^Class$/).selectOption({ label: `${classAName} (${yearName})` });
  await formDialog.getByRole('button', { name: /Save assignment/i }).click();
  await expect(adminPage.getByText(/Form-teacher assignment saved/i)).toBeVisible({
    timeout: 15_000,
  });

  await adminPage.getByRole('tab', { name: 'Subject teaching' }).click();
  await adminPage.getByRole('button', { name: /Assign subject teacher/i }).click();
  const teachDialog = adminPage.getByRole('dialog', { name: /Assign subject teacher/i });
  await expect(teachDialog).toBeVisible();
  const offeringSelect = teachDialog.getByLabel('Class-subject offering');
  const offeringValue = await offeringSelect.locator('option').evaluateAll((opts, name) => {
    const match = opts.find((opt) => (opt.textContent ?? '').includes(name));
    return match instanceof HTMLOptionElement ? match.value : '';
  }, classAName);
  expect(offeringValue).toBeTruthy();
  await offeringSelect.selectOption(offeringValue);
  await teachDialog.getByRole('button', { name: /Save assignment/i }).click();
  await expect(adminPage.getByText(/Teaching assignment saved/i)).toBeVisible({ timeout: 15_000 });
  await adminCtx.close();

  const teacherCtx = await contextForOrigin(browser, creds.schools.a.origin);
  const teacherPage = await teacherCtx.newPage();
  await loginAs(teacherPage, creds.schools.aTeacher);
  await teacherPage.goto('/app/attendance');
  await expect(teacherPage.getByRole('heading', { name: 'Attendance' })).toBeVisible();
  await expect(teacherPage.getByLabel('Class', { exact: true })).toContainText(classAName);
  await expect(teacherPage.getByLabel('Class', { exact: true })).not.toContainText(classBName);
  await teacherPage.getByLabel('Register date').fill(date);
  await teacherPage.getByRole('button', { name: /Load register/i }).click();
  await expect(
    teacherPage.getByRole('region', { name: 'Registers' }).locator('p.ms-att-print-only'),
  ).toContainText(`${classAName} · ${date}`, { timeout: 15_000 });
  await teacherPage.getByRole('radio', { name: 'present' }).first().click();
  await teacherPage.getByRole('button', { name: /Save register/i }).click();
  await expect(teacherPage.getByText(/Register saved/i)).toBeVisible({ timeout: 15_000 });
  await teacherPage.reload();
  await teacherPage.getByLabel('Register date').fill(date);
  await teacherPage.getByRole('button', { name: /Load register/i }).click();
  await expect(teacherPage.getByText(/Present 1/)).toBeVisible({ timeout: 15_000 });

  const teacherSession = await apiLogin(creds.schools.aTeacher);
  const otherClass = await loopbackRequest(
    creds.schools.a,
    'GET',
    `/api/v1/attendance/sessions?classGroupId=${seeded.classBId}&date=${date}`,
    { headers: { Cookie: teacherSession.cookie } },
  );
  expect(otherClass.status).toBe(403);
  await teacherCtx.close();

  const adminCtx2 = await contextForOrigin(browser, creds.schools.a.origin);
  const adminPage2 = await adminCtx2.newPage();
  await loginAs(adminPage2, creds.schools.a);
  await adminPage2.goto('/app/assignments');
  await adminPage2.getByRole('tab', { name: 'Form teachers' }).click();
  const endRow = adminPage2.getByRole('row').filter({ hasText: classAName });
  const patchDone = adminPage2.waitForResponse(
    (r) =>
      r.url().includes('/form-teacher-assignments/') && r.request().method() === 'PATCH',
  );
  await endRow.getByRole('button', { name: /^End$/ }).click();
  await patchDone;
  await expect(adminPage2.getByRole('status')).toContainText(
    /Form-teacher assignment ended/i,
    { timeout: 15_000 },
  );
  await adminCtx2.close();

  const afterEnd = await loopbackRequest(
    creds.schools.a,
    'GET',
    `/api/v1/attendance/sessions?classGroupId=${seeded.classAId}&date=${date}`,
    { headers: { Cookie: teacherSession.cookie } },
  );
  expect(afterEnd.status).toBe(403);

  const sessionB = await apiLogin(creds.schools.b);
  const isolated = await loopbackRequest(
    creds.schools.b,
    'GET',
    `/api/v1/attendance/sessions?classGroupId=${seeded.classAId}&date=${date}`,
    { headers: { Cookie: sessionB.cookie } },
  );
  expect(isolated.status).toBe(403);
  const isolatedAssign = await loopbackRequest(
    creds.schools.b,
    'GET',
    '/api/v1/form-teacher-assignments',
    { headers: { Cookie: sessionB.cookie } },
  );
  expect(isolatedAssign.status).toBe(200);
  const body = JSON.parse(isolatedAssign.body) as { assignments: Array<{ classGroupId: string }> };
  expect(body.assignments.some((a) => a.classGroupId === seeded.classAId)).toBe(false);
});
