import { test, expect } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { contextForOrigin, loadCreds, loginAs, loopbackRequest, apiLogin } from './helpers';

test('admin uploads document and commits student CSV; School B denied', async ({ browser }) => {
  const creds = loadCreds();
  const schoolA = creds.schools.a;
  const schoolB = creds.schools.b;
  const stamp = Date.now();
  const yearName = `Browser Year ${stamp}`;

  const session = await apiLogin(schoolA);
  const year = await loopbackRequest(schoolA, 'POST', '/api/v1/school/academic-years', {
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
  const grade = await loopbackRequest(schoolA, 'POST', '/api/v1/school/grade-levels', {
    headers: {
      Cookie: session.cookie,
      'x-csrf-token': session.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      code: `BG${String(stamp).slice(-4)}`,
      displayName: 'Browser Grade',
      educationStage: 'PRIMARY',
      sequenceNo: Number(String(stamp).slice(-5)),
    }),
  });
  expect(grade.status).toBe(201);
  const gradeId = (JSON.parse(grade.body) as { gradeLevel: { id: string } }).gradeLevel.id;
  const klass = await loopbackRequest(schoolA, 'POST', '/api/v1/school/classes', {
    headers: {
      Cookie: session.cookie,
      'x-csrf-token': session.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      academicYearId: yearId,
      gradeLevelId: gradeId,
      name: 'Browser Class A',
    }),
  });
  expect(klass.status).toBe(201);

  const adminCtx = await contextForOrigin(browser, schoolA.origin);
  const adminPage = await adminCtx.newPage();
  await loginAs(adminPage, schoolA);

  await adminPage.goto(`${schoolA.origin}/app/documents`);
  await expect(adminPage.locator('.ms-docs[data-hydrated="true"]')).toBeVisible({ timeout: 20_000 });
  await expect(adminPage.getByRole('heading', { name: 'Documents', exact: true })).toBeVisible();

  const dir = join(tmpdir(), `myskolos-pw-${stamp}`);
  mkdirSync(dir, { recursive: true });
  const pdfPath = join(dir, 'policy.pdf');
  writeFileSync(pdfPath, '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
  await adminPage.getByLabel('Title').fill('Browser policy');
  await adminPage.locator('input[type="file"]').setInputFiles(pdfPath);
  await adminPage.getByRole('button', { name: 'Upload' }).click();
  await expect(adminPage.getByText(/accepted and ready to download/i)).toBeVisible({
    timeout: 20_000,
  });
  await expect(adminPage.getByRole('link', { name: 'Download' }).first()).toBeVisible();

  const sessionB = await apiLogin(schoolB);
  const listB = await loopbackRequest(schoolB, 'GET', '/api/v1/documents', {
    headers: { Cookie: sessionB.cookie },
  });
  expect(listB.status).toBe(200);
  const docsB = JSON.parse(listB.body) as { documents: Array<{ title: string }> };
  expect(docsB.documents.some((d) => d.title === 'Browser policy')).toBe(false);

  await adminPage.goto(`${schoolA.origin}/app/imports`);
  await expect(adminPage.locator('.ms-mod[data-hydrated="true"]')).toBeVisible({ timeout: 20_000 });
  const csvPath = join(dir, 'students.csv');
  writeFileSync(
    csvPath,
    [
      'given_name,family_name,date_of_birth,academic_year_name,class_name,guardian_given_name,guardian_family_name,guardian_relationship',
      `Ada,Okoye,2015-01-15,${yearName},Browser Class A,Ifeoma,Okoye,mother`,
      `Bad,Row,nope,${yearName},Browser Class A,Ifeoma,Okoye,mother`,
    ].join('\n'),
  );
  await adminPage.locator('input[type="file"]').setInputFiles(csvPath);
  await adminPage.getByRole('button', { name: /^Upload$/ }).click();
  await expect(adminPage.getByText(/1 valid, 1 invalid/i)).toBeVisible({ timeout: 20_000 });
  await adminPage.getByRole('button', { name: 'Commit valid rows' }).click();
  await expect(adminPage.getByText(/^Committed .+: created 1,/i)).toBeVisible({
    timeout: 20_000,
  });

  await adminPage.goto(`${schoolA.origin}/app/students`);
  await expect(adminPage.getByRole('heading', { name: 'Students', level: 1 })).toBeVisible({
    timeout: 20_000,
  });
  await expect(adminPage.getByText(/Ada/i).first()).toBeVisible({ timeout: 15_000 });

  const jobs = await loopbackRequest(schoolA, 'GET', '/api/v1/imports', {
    headers: { Cookie: session.cookie },
  });
  const jobList = JSON.parse(jobs.body) as { jobs: Array<{ id: string; createdCount: number }> };
  const jobId = jobList.jobs[0]!.id;
  const again = await loopbackRequest(schoolA, 'POST', `/api/v1/imports/${jobId}/commit`, {
    headers: {
      Cookie: session.cookie,
      'x-csrf-token': session.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ idempotencyKey: `browser-repeat-${stamp}` }),
  });
  expect(again.status).toBe(200);
  expect((JSON.parse(again.body) as { job: { createdCount: number } }).job.createdCount).toBe(1);

  const bJob = await loopbackRequest(schoolB, 'GET', `/api/v1/imports/${jobId}`, {
    headers: { Cookie: sessionB.cookie },
  });
  expect(bJob.status).toBe(403);

  await adminCtx.close();
});
