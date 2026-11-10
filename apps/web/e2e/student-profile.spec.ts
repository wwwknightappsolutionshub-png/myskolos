import { test, expect } from '@playwright/test';
import { contextForOrigin, loadCreds, loginAs, loopbackRequest, apiLogin } from './helpers';

const creds = loadCreds();
const stamp = Date.now();
const yearName = `AY-SDP-${stamp}`;
const className = `SDP A ${stamp}`;
const pupilGiven = `Sade${stamp}`;
const scheduleName = `SDP fees ${stamp}`;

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
      code: `S${String(stamp).slice(-4)}`,
      displayName: 'SDP Grade',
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

  const created = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/students', {
    headers,
    body: JSON.stringify({
      academicYearId: yearId,
      classGroupId: classId,
      givenName: pupilGiven,
      familyName: 'Profile',
      dateOfBirth: '2015-02-27',
      gender: 'female',
      addressLine: '8 Ahmadu Bello Way, Abuja',
      guardian: {
        givenName: 'Guard',
        familyName: 'Profile',
        relationship: 'parent',
        email: `g.sdp.${stamp}@example.test`,
      },
    }),
  });
  expect(created.status).toBe(201);
  const studentId = (JSON.parse(created.body) as { student: { id: string } }).student.id;

  const schedule = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/fees/schedules', {
    headers,
    body: JSON.stringify({
      name: scheduleName,
      academicYearId: yearId,
      academicTermId: termId,
      classGroupId: classId,
      dueOn: '2026-10-15',
      items: [{ code: 'TUITION', description: 'Tuition', quantity: 1, unitPriceKobo: 5000000 }],
    }),
  });
  expect(schedule.status).toBe(201);
  const scheduleId = (JSON.parse(schedule.body) as { schedule: { id: string } }).schedule.id;

  const activate = await loopbackRequest(
    creds.schools.a,
    'POST',
    `/api/v1/fees/schedules/${scheduleId}/activate`,
    { headers, body: '{}' },
  );
  expect(activate.status).toBe(200);

  const invoices = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/fees/invoices', {
    headers,
    body: JSON.stringify({ feeScheduleId: scheduleId, studentIds: [studentId] }),
  });
  expect(invoices.status).toBe(201);
  const invoiceId = (JSON.parse(invoices.body) as { invoices: Array<{ id: string }> }).invoices[0]
    ?.id;
  expect(invoiceId).toBeTruthy();

  return { studentId, invoiceId: invoiceId!, headers };
}

test('student profile bio, enrollment highlight, fees tab, cancel alignment, icons', async ({
  browser,
}) => {
  const { studentId, invoiceId, headers } = await seed();

  const patch = await loopbackRequest(creds.schools.a, 'PATCH', `/api/v1/students/${studentId}`, {
    headers,
    body: JSON.stringify({
      nationality: 'Nigerian',
      religion: 'Islam',
      stateOfOrigin: 'Kano',
      notes: 'Seed note',
      transportThisTerm: 'Not on a school bus route',
      libraryBooksOut: 'None',
      hostelThisTerm: 'Not a boarder this term',
      feePaymentRisk: 'too_new',
    }),
  });
  expect(patch.status).toBe(200);

  const promise = await loopbackRequest(
    creds.schools.a,
    'POST',
    `/api/v1/fees/invoices/${invoiceId}/promise`,
    {
      headers,
      body: JSON.stringify({ promisedPayOn: '2026-11-30', promisedNote: 'Parent pledged term fee' }),
    },
  );
  expect(promise.status).toBe(200);

  const detailApi = await loopbackRequest(creds.schools.a, 'GET', `/api/v1/students/${studentId}`, {
    headers,
  });
  expect(detailApi.status).toBe(200);
  const bundle = JSON.parse(detailApi.body) as {
    student: { nationality: string; transportThisTerm: string };
    enrolments: Array<{ isCurrent?: boolean }>;
    capabilities: {
      canViewFees: boolean;
      canViewLifeGoals: boolean;
      canEditProfile: boolean;
    };
    feeAccounts: { rows: Array<{ accountStatus: string }> } | null;
  };
  expect(bundle.student.nationality).toBe('Nigerian');
  expect(bundle.student.transportThisTerm).toBe('No');
  expect(bundle.capabilities.canViewFees).toBe(true);
  expect(bundle.capabilities.canViewLifeGoals).toBe(true);
  expect(bundle.enrolments.some((e) => e.isCurrent)).toBe(true);
  expect(bundle.feeAccounts?.rows.some((r) => r.accountStatus === 'promised')).toBe(true);

  const adminCtx = await contextForOrigin(browser, creds.schools.a.origin);
  const page = await adminCtx.newPage();
  await loginAs(page, creds.schools.a);
  await page.goto(`${creds.schools.a.origin}/app/students/${studentId}`);
  await expect(page.getByRole('heading', { name: /Student Bio|profile/i }).first()).toBeVisible({
    timeout: 30_000,
  });

  await expect(page.getByRole('tab', { name: /Student Bio/i })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Enrollment/i })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Fees & Accounts/i })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Life Goals/i })).toBeVisible();

  await page.getByRole('button', { name: /^Edit$/i }).click();
  await expect(page.getByLabel(/^Nationality$/i)).toBeVisible();
  await page.getByLabel(/^Nationality$/i).fill('Nigerian');
  await page.getByLabel(/^Religion$/i).fill('Islam');
  await page.getByLabel(/State of origin/i).fill('Kano');
  await expect(page.locator('.ms-sdp-bursary-value').first()).toContainText('No');
  await page.getByLabel(/Library books out/i).fill('None');
  await page.getByLabel(/Hostel this term/i).fill('Not a boarder this term');
  await page.getByRole('button', { name: /Save profile/i }).click();
  await expect(page.getByRole('status')).toContainText(/saved/i, { timeout: 15_000 });

  await page.getByRole('button', { name: /^Edit$/i }).click();
  const cancel = page.getByRole('button', { name: /^Cancel$/i }).first();
  await expect(cancel).toBeVisible();
  const cancelBox = await cancel.boundingBox();
  const saveBox = await page.getByRole('button', { name: /Save profile/i }).boundingBox();
  expect(cancelBox && saveBox).toBeTruthy();
  if (cancelBox && saveBox) {
    expect(Math.abs(cancelBox.height - saveBox.height)).toBeLessThanOrEqual(8);
  }
  await cancel.click();

  await page.getByRole('tab', { name: /Enrollment/i }).click();
  await expect(page.locator('.ms-sdp-card-current')).toBeVisible();
  await expect(page.locator('.ms-sdp-card-current')).toContainText(className);

  await page.getByRole('tab', { name: /Fees & Accounts/i }).click();
  await expect(page.getByText(/Promised to pay|Owing|Fully paid/i).first()).toBeVisible();
  await expect(page.getByText(scheduleName).first()).toBeVisible();

  await page.getByRole('tab', { name: /Life Goals/i }).click();
  await page.getByLabel(/^Title$/i).fill('Become an engineer');
  await page.getByRole('button', { name: /Save goal/i }).click();
  await expect(page.getByText('Become an engineer')).toBeVisible({ timeout: 15_000 });

  await expect(page.getByRole('button', { name: /Withdraw/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /Promote/i })).toBeVisible();

  await page.getByRole('button', { name: /Withdraw/i }).click();
  const modalCancel = page.getByRole('dialog').getByRole('button', { name: /^Cancel$/i });
  await expect(modalCancel).toBeVisible();
  const modalCancelBox = await modalCancel.boundingBox();
  const confirmBox = await page
    .getByRole('dialog')
    .getByRole('button', { name: /Confirm withdraw/i })
    .boundingBox();
  if (modalCancelBox && confirmBox) {
    expect(Math.abs(modalCancelBox.height - confirmBox.height)).toBeLessThanOrEqual(8);
  }
  await modalCancel.click();

  await adminCtx.close();
});
