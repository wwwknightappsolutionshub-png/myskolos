import { test, expect } from '@playwright/test';
import {
  apiLogin,
  contextForOrigin,
  enrollMfaViaApi,
  loadCreds,
  loginAs,
  loginViaUi,
  loopbackRequest,
} from './helpers';

const creds = loadCreds();
const stamp = Date.now();
const givenName = `PorAda${stamp}`;
const familyName = 'Portal';
const yearName = `AY-Por-${stamp}`;
const guardianEmail = `gua.e2e.${stamp}@example.test`;
const studentEmail = `stu.e2e.${stamp}@example.test`;
const portalPassword = 'Portal-Pass-99';
const schoolTitle = `School notice ${stamp}`;
const staffTitle = `Staff notice ${stamp}`;
const guardianTitle = `Guardian notice ${stamp}`;
const draftTitle = `Hidden draft ${stamp}`;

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
      code: `P${String(stamp).slice(-4)}`,
      displayName: 'Portal Grade',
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
      name: `POR ${stamp}`,
    }),
  });
  expect(klass.status).toBe(201);
  return {
    session,
    yearId,
    classId: (JSON.parse(klass.body) as { class: { id: string } }).class.id,
  };
}

async function loginNext(
  page: import('@playwright/test').Page,
  school: { origin: string; email: string; password: string; totpSecret?: string },
  next: string,
  heading: string,
) {
  // Fresh portal accounts must complete mandatory MFA enrollment before Portal.
  await loginViaUi(page, school, { next, heading });
}

test('admin publishes announcements and provisions portals; recipients stay scoped', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const seeded = await seedYearGradeClass();
  const staffAnn = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/announcements', {
    headers: {
      Cookie: seeded.session.cookie,
      'x-csrf-token': seeded.session.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      title: staffTitle,
      body: 'Staff only. Guardians must not see this.',
      audienceType: 'staff',
    }),
  });
  expect(staffAnn.status).toBe(201);
  const staffId = (JSON.parse(staffAnn.body) as { announcement: { id: string } }).announcement.id;
  const publishStaff = await loopbackRequest(
    creds.schools.a,
    'POST',
    `/api/v1/announcements/${staffId}/publish`,
    {
      headers: {
        Cookie: seeded.session.cookie,
        'x-csrf-token': seeded.session.csrf,
        'content-type': 'application/json',
      },
      body: '{}',
    },
  );
  expect(publishStaff.status).toBe(201);

  const otherStudent = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/students', {
    headers: {
      Cookie: seeded.session.cookie,
      'x-csrf-token': seeded.session.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      academicYearId: seeded.yearId,
      classGroupId: seeded.classId,
      givenName: 'Other',
      familyName: `Por${stamp}`,
      dateOfBirth: '2014-08-08',
      guardian: {
        givenName: 'Unrelated',
        familyName: 'Adult',
        relationship: 'father',
        email: `other.por.${stamp}@example.test`,
      },
    }),
  });
  expect(otherStudent.status).toBe(201);
  const otherStudentId = (JSON.parse(otherStudent.body) as { student: { id: string } }).student.id;

  const adminCtx = await contextForOrigin(browser, creds.schools.a.origin);
  const page = await adminCtx.newPage();
  await loginAs(page, creds.schools.a);

  await page.goto('/app/students');
  await expect(page.locator('h1').filter({ hasText: 'Students' })).toBeVisible();
  await page.getByRole('button', { name: /^\+ Add new$/ }).click();
  const create = page.getByRole('dialog', { name: 'Add new student' });
  await expect(create).toBeVisible();
  await create.getByLabel('Academic year').selectOption({ label: yearName });
  await create.getByLabel('First name', { exact: true }).fill(givenName);
  await create.getByLabel('Last name', { exact: true }).fill(familyName);
  await create.getByLabel('Date of birth').fill('2014-08-08');
  await create.getByLabel('Guardian name').fill('Unrelated Adult');
  await create.getByRole('button', { name: 'Create student' }).click();
  await expect(page.getByText(/Student .+ created/i)).toBeVisible({ timeout: 15_000 });
  await page
    .getByRole('row')
    .filter({ hasText: givenName })
    .getByRole('link')
    .first()
    .click();
  await expect(page.getByRole('heading', { name: `${givenName} ${familyName}` })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.locator('.ms-sdp[data-hydrated="true"]')).toBeVisible();
  const studentPath = new URL(page.url()).pathname;
  const studentId = studentPath.split('/').pop();
  expect(studentId).toBeTruthy();
  const adminSession = await apiLogin(creds.schools.a);
  const studentDetail = await loopbackRequest(
    creds.schools.a,
    'GET',
    `/api/v1/students/${studentId}`,
    { headers: { Cookie: adminSession.cookie } },
  );
  expect(studentDetail.status).toBe(200);
  const guardianRow = (
    JSON.parse(studentDetail.body) as {
      guardians: Array<{ guardianId?: string; guardian: { id?: string } }>;
    }
  ).guardians[0];
  const guardianId = guardianRow?.guardianId ?? guardianRow?.guardian.id;
  expect(guardianId).toBeTruthy();
  const grantGuardian = await loopbackRequest(
    creds.schools.a,
    'POST',
    '/api/v1/portal/access/guardian',
    {
      headers: {
        Cookie: adminSession.cookie,
        'x-csrf-token': adminSession.csrf,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        guardianId,
        email: guardianEmail,
        password: portalPassword,
        displayName: 'Guardian Portal',
      }),
    },
  );
  expect(grantGuardian.status).toBe(201);
  const grantStudent = await loopbackRequest(
    creds.schools.a,
    'POST',
    '/api/v1/portal/access/student',
    {
      headers: {
        Cookie: adminSession.cookie,
        'x-csrf-token': adminSession.csrf,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        studentId,
        email: studentEmail,
        password: portalPassword,
        displayName: `${givenName} ${familyName}`,
      }),
    },
  );
  expect(grantStudent.status).toBe(201);
  const portalSchool = {
    host: creds.schools.a.host,
    origin: creds.schools.a.origin,
    password: portalPassword,
  };
  const guardianTotp = await enrollMfaViaApi({ ...portalSchool, email: guardianEmail });
  const studentTotp = await enrollMfaViaApi({ ...portalSchool, email: studentEmail });

  await page.goto('/app/announcements');
  await expect(page.getByRole('heading', { name: 'Announcements', exact: true })).toBeVisible();
  await expect(page.locator('.ms-ann[data-hydrated="true"]')).toBeVisible();
  const unpublishedDraft = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/announcements', {
    headers: {
      Cookie: adminSession.cookie,
      'x-csrf-token': adminSession.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      title: draftTitle,
      body: 'Draft stays hidden from recipients.',
      audienceType: 'school',
    }),
  });
  expect(unpublishedDraft.status).toBe(201);

  const schoolDraft = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/announcements', {
    headers: {
      Cookie: adminSession.cookie,
      'x-csrf-token': adminSession.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      title: schoolTitle,
      body: 'Whole-school published notice.',
      audienceType: 'school',
    }),
  });
  expect(schoolDraft.status).toBe(201);
  const schoolId = (JSON.parse(schoolDraft.body) as { announcement: { id: string } }).announcement
    .id;
  const publishSchool = await loopbackRequest(
    creds.schools.a,
    'POST',
    `/api/v1/announcements/${schoolId}/publish`,
    {
      headers: {
        Cookie: adminSession.cookie,
        'x-csrf-token': adminSession.csrf,
        'content-type': 'application/json',
      },
      body: '{}',
    },
  );
  expect(publishSchool.status).toBe(201);
  const guardianDraft = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/announcements', {
    headers: {
      Cookie: adminSession.cookie,
      'x-csrf-token': adminSession.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      title: guardianTitle,
      body: 'Guardian published notice.',
      audienceType: 'guardians',
    }),
  });
  expect(guardianDraft.status).toBe(201);
  const guardianAnnId = (JSON.parse(guardianDraft.body) as { announcement: { id: string } })
    .announcement.id;
  const publishGuardian = await loopbackRequest(
    creds.schools.a,
    'POST',
    `/api/v1/announcements/${guardianAnnId}/publish`,
    {
      headers: {
        Cookie: adminSession.cookie,
        'x-csrf-token': adminSession.csrf,
        'content-type': 'application/json',
      },
      body: '{}',
    },
  );
  expect(publishGuardian.status).toBe(201);
  await page.goto(`/app/announcements/${schoolId}`);
  await expect(page.getByRole('heading', { name: schoolTitle })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.ms-sg-status')).toHaveText(/published/i);

  await Promise.all([
    page.waitForURL(/\/welcome/, { timeout: 30_000 }),
    page.getByRole('button', { name: 'Sign out' }).click(),
  ]);

  const guardianCtx = await contextForOrigin(browser, creds.schools.a.origin);
  const guardianPage = await guardianCtx.newPage();
  await loginNext(
    guardianPage,
    { ...creds.schools.a, email: guardianEmail, password: portalPassword, totpSecret: guardianTotp },
    '/app/portal',
    'Dashboard',
  );
  await expect(guardianPage.getByRole('link', { name: /Payroll/i })).toHaveCount(0);
  await expect(guardianPage.getByRole('link', { name: new RegExp(givenName) })).toBeVisible();
  await guardianPage.goto('/app/announcements');
  await expect(guardianPage.getByRole('link', { name: new RegExp(guardianTitle) })).toBeVisible();
  await expect(guardianPage.getByRole('link', { name: new RegExp(schoolTitle) })).toBeVisible();
  await expect(guardianPage.getByText(draftTitle)).toHaveCount(0);
  await expect(guardianPage.getByText(staffTitle)).toHaveCount(0);
  await guardianPage.getByRole('link', { name: new RegExp(guardianTitle) }).click();
  await expect(guardianPage.getByText(/Guardian published notice/)).toBeVisible();
  await guardianPage.goto('/app/portal');
  await guardianPage.getByRole('link', { name: new RegExp(givenName) }).click();
  await expect(guardianPage.locator('h1.ms-display')).toHaveText(
    `${givenName} ${familyName}`,
    { timeout: 15_000 },
  );
  await expect(guardianPage.getByText(/Published report cards/i)).toBeVisible();
  await guardianPage.reload();
  await expect(guardianPage.locator('h1.ms-display')).toHaveText(`${givenName} ${familyName}`);
  await guardianPage.goto(`/app/portal/children/${otherStudentId}`);
  await expect(guardianPage.getByText(/not linked to the signed-in account/i)).toBeVisible();
  await Promise.all([
    guardianPage.waitForURL(/\/welcome/, { timeout: 30_000 }),
    guardianPage.getByRole('button', { name: 'Sign out' }).click(),
  ]);
  await expect(guardianPage.getByRole('heading', { name: 'Sign in' })).toBeVisible({
    timeout: 15_000,
  });

  const studentCtx = await contextForOrigin(browser, creds.schools.a.origin);
  const studentPage = await studentCtx.newPage();
  await loginNext(
    studentPage,
    { ...creds.schools.a, email: studentEmail, password: portalPassword, totpSecret: studentTotp },
    '/app/portal',
    'Dashboard',
  );
  await studentPage.getByRole('link', { name: /Open my permitted records/i }).click();
  await expect(studentPage.locator('h1.ms-display')).toHaveText(`${givenName} ${familyName}`, {
    timeout: 15_000,
  });
  await studentPage.goto(`/app/portal/children/${otherStudentId}`);
  await expect(studentPage.getByText(/not linked to the signed-in account/i)).toBeVisible();

  const teacherCtx = await contextForOrigin(browser, creds.schools.a.origin);
  const teacherPage = await teacherCtx.newPage();
  await loginAs(teacherPage, creds.schools.aTeacher);
  await teacherPage.goto('/app/portal/staff');
  await expect(teacherPage.getByRole('heading', { name: 'About Me', exact: true })).toBeVisible();
  await expect(teacherPage.getByRole('link', { name: /Payroll/i })).toHaveCount(0);
  await expect(
    teacherPage.getByRole('button', { name: /finalize|mark paid|payslip/i }),
  ).toHaveCount(0);
  await expect(teacherPage.getByText(/NGN \d/)).toHaveCount(0);
  await teacherPage.goto('/app/announcements');
  await expect(teacherPage.getByRole('link', { name: new RegExp(staffTitle) })).toBeVisible();
  await expect(teacherPage.getByText(guardianTitle)).toHaveCount(0);

  const sessionB = await apiLogin(creds.schools.b);
  const listB = await loopbackRequest(creds.schools.b, 'GET', '/api/v1/announcements', {
    headers: { Cookie: sessionB.cookie },
  });
  expect(listB.status).toBe(200);
  const titles = (
    JSON.parse(listB.body) as { announcements: Array<{ title: string }> }
  ).announcements.map((row) => row.title);
  expect(titles).not.toContain(schoolTitle);
  expect(titles).not.toContain(guardianTitle);

  const childB = await loopbackRequest(
    creds.schools.b,
    'GET',
    `/api/v1/portal/children/${otherStudentId}`,
    { headers: { Cookie: sessionB.cookie } },
  );
  expect(childB.status).toBe(403);

  const registerRes = await loopbackRequest(creds.schools.a, 'GET', '/register');
  expect([404, 308, 301]).toContain(registerRes.status);
  if (registerRes.status === 200) {
    expect(registerRes.body).not.toMatch(/create an account|self-registration/i);
  }
});
