import { test, expect } from '@playwright/test';
import { contextForOrigin, loadCreds, loginAs, loopbackRequest, apiLogin } from './helpers';

const creds = loadCreds();
const stamp = Date.now();
const yearName = `AY-Asm-${stamp}`;
const classAName = `ASM A ${stamp}`;
const classBName = `ASM B ${stamp}`;
const title = `Mid-term ${stamp}`;
const pupilGiven = `Chika${stamp}`;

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
      code: `A${String(stamp).slice(-4)}`,
      displayName: 'Assess Grade',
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
    body: JSON.stringify({ code: `E${String(stamp).slice(-4)}`, name: 'English' }),
  });
  expect(subject.status).toBe(201);
  const subjectId = (JSON.parse(subject.body) as { subject: { id: string } }).subject.id;
  const offeringA = await loopbackRequest(
    creds.schools.a,
    'POST',
    '/api/v1/school/class-subject-offerings',
    { headers, body: JSON.stringify({ classGroupId: classAId, subjectId }) },
  );
  const offeringB = await loopbackRequest(
    creds.schools.a,
    'POST',
    '/api/v1/school/class-subject-offerings',
    { headers, body: JSON.stringify({ classGroupId: classBId, subjectId }) },
  );
  expect(offeringA.status).toBe(201);
  expect(offeringB.status).toBe(201);
  const offeringAId = (JSON.parse(offeringA.body) as { offering: { id: string } }).offering.id;
  const offeringBId = (JSON.parse(offeringB.body) as { offering: { id: string } }).offering.id;
  const created = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/students', {
    headers,
    body: JSON.stringify({
      academicYearId: yearId,
      classGroupId: classAId,
      givenName: pupilGiven,
      familyName: 'Asm',
      dateOfBirth: '2015-04-12',
      guardian: {
        givenName: 'Guard',
        familyName: 'Asm',
        relationship: 'parent',
        email: `g.asm.${stamp}@example.test`,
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
      teacherAccounts: Array<{ id: string; email: string; staffProfileId: string | null }>;
    }
  ).teacherAccounts.find((a) => a.email === creds.schools.aTeacher.email);
  expect(teacherAccount).toBeTruthy();
  let staffId = teacherAccount!.staffProfileId;
  if (!staffId) {
    const staff = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/staff', {
      headers,
      body: JSON.stringify({
        givenName: 'Ada',
        familyName: `Asm${stamp}`,
        accountId: teacherAccount!.id,
      }),
    });
    expect(staff.status).toBe(201);
    staffId = (JSON.parse(staff.body) as { staff: { id: string } }).staff.id;
  }
  const teaching = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/teaching-assignments', {
    headers,
    body: JSON.stringify({
      staffProfileId: staffId,
      classSubjectOfferingId: offeringAId,
      startsOn: '2026-09-01',
    }),
  });
  expect(teaching.status).toBe(201);

  const other = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/assessments', {
    headers,
    body: JSON.stringify({
      classSubjectOfferingId: offeringBId,
      academicTermId: (JSON.parse(term.body) as { academicTerm: { id: string } }).academicTerm.id,
      title: `Other ${stamp}`,
      assessmentType: 'test',
      maxScore: 40,
      status: 'open',
    }),
  });
  expect(other.status).toBe(201);
  const otherId = (JSON.parse(other.body) as { assessment: { id: string } }).assessment.id;
  return { offeringAId, otherId };
}

test('teacher creates assigned assessment, scores persist, unassigned and School B denied', async ({
  browser,
}) => {
  const seeded = await seed();
  const teacherCtx = await contextForOrigin(browser, creds.schools.a.origin);
  const teacherPage = await teacherCtx.newPage();
  await loginAs(teacherPage, creds.schools.aTeacher);
  await teacherPage.goto('/app/assessments');
  await expect(
    teacherPage.getByRole('heading', { name: 'Assessments', exact: true }),
  ).toBeVisible();
  const offering = teacherPage.getByLabel('Class / subject');
  await expect(offering).toContainText(classAName);
  await expect(offering).not.toContainText(classBName);
  await teacherPage.getByRole('button', { name: 'Add assessment' }).click();
  await teacherPage.getByLabel('Title').fill(title);
  await teacherPage.getByLabel('Maximum score').fill('40');
  await teacherPage.getByRole('button', { name: /Save assessment/i }).click();
  await expect(teacherPage.getByText(/Assessment created/i)).toBeVisible({ timeout: 15_000 });
  await teacherPage
    .getByRole('listitem')
    .filter({ hasText: title })
    .getByRole('link', { name: 'Enter scores' })
    .click();
  await expect(teacherPage.getByRole('heading', { name: title })).toBeVisible({ timeout: 15_000 });
  await expect(teacherPage.getByText(/Missing 1/)).toBeVisible();
  await expect(teacherPage.locator('form[data-hydrated="true"]')).toBeVisible();
  await teacherPage.getByLabel('Score').fill('28');
  await teacherPage.getByRole('button', { name: /Save scores/i }).click();
  await expect(teacherPage.getByText(/Scores saved/i)).toBeVisible({ timeout: 15_000 });
  await teacherPage.reload();
  await expect(teacherPage.getByLabel('Score')).toHaveValue('28');
  await expect(teacherPage.getByText(/Saved/)).toBeVisible();
  await expect(teacherPage.getByText(/Entered 1/)).toBeVisible();

  const teacherSession = await apiLogin(creds.schools.aTeacher);
  const unassigned = await loopbackRequest(
    creds.schools.a,
    'GET',
    `/api/v1/assessments/${seeded.otherId}/scores`,
    { headers: { Cookie: teacherSession.cookie } },
  );
  expect(unassigned.status).toBe(403);

  const createdList = await loopbackRequest(creds.schools.a, 'GET', '/api/v1/assessments', {
    headers: { Cookie: teacherSession.cookie },
  });
  expect(createdList.status).toBe(200);
  const own = (
    JSON.parse(createdList.body) as { assessments: Array<{ id: string; title: string }> }
  ).assessments.find((a) => a.title === title);
  expect(own).toBeTruthy();

  const sessionB = await apiLogin(creds.schools.b);
  const isolated = await loopbackRequest(
    creds.schools.b,
    'GET',
    `/api/v1/assessments/${own!.id}/scores`,
    { headers: { Cookie: sessionB.cookie } },
  );
  expect(isolated.status).toBe(403);
  await teacherCtx.close();
});
