import { test, expect } from '@playwright/test';
import { contextForOrigin, loadCreds, loginAs, loopbackRequest, apiLogin } from './helpers';

const creds = loadCreds();
const stamp = Date.now();
const yearName = `AY-Rep-${stamp}`;
const className = `REP A ${stamp}`;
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
  const termId = (JSON.parse(term.body) as { academicTerm: { id: string } }).academicTerm.id;
  const grade = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/school/grade-levels', {
    headers,
    body: JSON.stringify({
      code: `R${String(stamp).slice(-4)}`,
      displayName: 'Result Grade',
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
  const subject = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/school/subjects', {
    headers,
    body: JSON.stringify({ code: `R${String(stamp).slice(-4)}`, name: 'English' }),
  });
  expect(subject.status).toBe(201);
  const subjectId = (JSON.parse(subject.body) as { subject: { id: string } }).subject.id;
  const offering = await loopbackRequest(
    creds.schools.a,
    'POST',
    '/api/v1/school/class-subject-offerings',
    { headers, body: JSON.stringify({ classGroupId: classId, subjectId }) },
  );
  expect(offering.status).toBe(201);
  const offeringId = (JSON.parse(offering.body) as { offering: { id: string } }).offering.id;
  const created = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/students', {
    headers,
    body: JSON.stringify({
      academicYearId: yearId,
      classGroupId: classId,
      givenName: pupilGiven,
      familyName: 'Rep',
      dateOfBirth: '2015-04-12',
      guardian: {
        givenName: 'Guard',
        familyName: 'Rep',
        relationship: 'parent',
        email: `g.rep.${stamp}@example.test`,
      },
    }),
  });
  expect(created.status).toBe(201);
  const studentId = (JSON.parse(created.body) as { student: { id: string } }).student.id;
  const assessment = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/assessments', {
    headers,
    body: JSON.stringify({
      classSubjectOfferingId: offeringId,
      academicTermId: termId,
      title: `Mid-term ${stamp}`,
      assessmentType: 'test',
      maxScore: 40,
      status: 'open',
    }),
  });
  expect(assessment.status).toBe(201);
  const assessmentId = (JSON.parse(assessment.body) as { assessment: { id: string } }).assessment
    .id;
  const scored = await loopbackRequest(
    creds.schools.a,
    'PUT',
    `/api/v1/assessments/${assessmentId}/scores`,
    {
      headers,
      body: JSON.stringify({ records: [{ studentId, score: 28 }] }),
    },
  );
  expect(scored.status).toBe(200);
  return { offeringId, assessmentId, studentId, termId };
}

test('admin generates snapshot, publish freezes scores, correction preserves history, School B denied', async ({
  browser,
}) => {
  const seeded = await seed();
  const adminCtx = await contextForOrigin(browser, creds.schools.a.origin);
  const page = await adminCtx.newPage();
  await loginAs(page, creds.schools.a);
  await page.goto('/app/results');
  await expect(page.getByRole('heading', { name: 'Results', exact: true })).toBeVisible();
  const offering = page.getByRole('combobox', { name: 'Offering' });
  const offeringOption = `${className} · R${String(stamp).slice(-4)} English (${yearName})`;
  await expect(offering).toContainText(offeringOption);
  await offering.selectOption({ label: offeringOption });
  await page.getByRole('button', { name: /Review completeness/i }).click();
  await expect(page.getByText(/0 with gaps/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/approved calculation policy/i).first()).toBeVisible();
  await page.getByRole('button', { name: /Generate draft results/i }).click();
  await expect(page.getByText(/Draft results generated/i)).toBeVisible({ timeout: 15_000 });
  await page.getByRole('link', { name: /draft v/i }).click();
  await expect(page.getByRole('heading', { name: /Report card snapshot/i })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByText('28').first()).toBeVisible();
  await expect(page.getByText(/Term total:\s+unavailable/i)).toBeVisible();
  await expect(page.locator('.ms-card[data-hydrated="true"]')).toBeVisible();
  await page.getByRole('button', { name: /Finalize snapshot/i }).click();
  await expect(page.getByText(/Snapshot is now finalized/i)).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: /Publish snapshot/i }).click();
  await expect(page.getByText(/Snapshot is now published/i)).toBeVisible({ timeout: 15_000 });

  const session = await apiLogin(creds.schools.a);
  const updated = await loopbackRequest(
    creds.schools.a,
    'PUT',
    `/api/v1/assessments/${seeded.assessmentId}/scores`,
    {
      headers: {
        Cookie: session.cookie,
        'x-csrf-token': session.csrf,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ records: [{ studentId: seeded.studentId, score: 31 }] }),
    },
  );
  expect(updated.status).toBe(200);
  await page.reload();
  await expect(page.getByText('28', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('31', { exact: true })).toHaveCount(0);

  await page.getByLabel('Correction reason').fill('Corrected after remarking');
  await page.getByRole('button', { name: /Generate corrected version/i }).click();
  await expect(page.getByText(/Snapshot is now draft/i)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('31', { exact: true }).first()).toBeVisible();
  await page.getByRole('link', { name: /v1 · superseded/i }).click();
  await expect(page.getByText('28', { exact: true }).first()).toBeVisible();

  const preview = await loopbackRequest(
    creds.schools.a,
    'GET',
    `/api/v1/results?offeringId=${seeded.offeringId}&academicTermId=${seeded.termId}`,
    { headers: { Cookie: session.cookie } },
  );
  expect(preview.status).toBe(200);
  const snap = (
    JSON.parse(preview.body) as {
      pupils: Array<{ currentSnapshot: { id: string } | null }>;
    }
  ).pupils[0]?.currentSnapshot;
  expect(snap).toBeTruthy();

  const sessionB = await apiLogin(creds.schools.b);
  const isolated = await loopbackRequest(creds.schools.b, 'GET', `/api/v1/results/${snap!.id}`, {
    headers: { Cookie: sessionB.cookie },
  });
  expect(isolated.status).toBe(403);

  const teacherSession = await apiLogin(creds.schools.aTeacher);
  const teacherDenied = await loopbackRequest(
    creds.schools.a,
    'POST',
    `/api/v1/results/${snap!.id}/finalize`,
    {
      headers: {
        Cookie: teacherSession.cookie,
        'x-csrf-token': teacherSession.csrf,
        'content-type': 'application/json',
      },
      body: '{}',
    },
  );
  expect(teacherDenied.status).toBe(403);
  await adminCtx.close();
});
