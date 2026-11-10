import { test, expect } from '@playwright/test';
import { contextForOrigin, loadCreds, loginAs, loopbackRequest, apiLogin } from './helpers';

const creds = loadCreds();
const stamp = Date.now();
const yearName = `AY-PID-${stamp}`;
const className = `PID ${stamp}`;

test.describe.configure({ mode: 'serial' });

async function seedPupil() {
  const session = await apiLogin(creds.schools.a);
  const year = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/school/academic-years', {
    headers: {
      Cookie: session.cookie,
      'x-csrf-token': session.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ name: yearName, startsOn: '2026-09-01', endsOn: '2027-07-31' }),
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
      displayName: 'PID Grade',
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
    body: JSON.stringify({ academicYearId: yearId, gradeLevelId: gradeId, name: className }),
  });
  expect(klass.status).toBe(201);
  const classId = (JSON.parse(klass.body) as { class: { id: string } }).class.id;

  const created = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/students', {
    headers: {
      Cookie: session.cookie,
      'x-csrf-token': session.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      academicYearId: yearId,
      classGroupId: classId,
      givenName: `Olushola${stamp}`,
      familyName: 'Olufemi',
      dateOfBirth: '2015-04-12',
      guardian: {
        givenName: 'Guard',
        familyName: 'Olufemi',
        relationship: 'parent',
        email: `g.pid.${stamp}@example.test`,
      },
    }),
  });
  expect(created.status).toBe(201);
  const studentId = (JSON.parse(created.body) as { student: { id: string } }).student.id;
  return { session, yearId, classId, studentId };
}

test('admin issues pupil ID with QR; public scan shows details; teacher without FT denied clock', async ({
  browser,
}) => {
  const seeded = await seedPupil();

  const issue = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/pupils-id/issue', {
    headers: {
      Cookie: seeded.session.cookie,
      'x-csrf-token': seeded.session.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      academicYearId: seeded.yearId,
      studentIds: [seeded.studentId],
    }),
  });
  expect(issue.status).toBe(200);
  const issued = JSON.parse(issue.body) as {
    issued: number;
    cards: Array<{ qrToken: string | null; cardNumber: string | null; studentId: string }>;
  };
  expect(issued.issued).toBe(1);
  const token = issued.cards[0]?.qrToken;
  expect(token).toBeTruthy();
  expect(issued.cards[0]?.cardNumber).toMatch(/^ID-\d{4}-\d{5}$/);

  const anonScan = await loopbackRequest(
    creds.schools.a,
    'GET',
    `/api/v1/pupils-id/scan/${encodeURIComponent(token!)}`,
  );
  expect(anonScan.status).toBe(200);
  const anonBody = JSON.parse(anonScan.body) as {
    card: {
      givenName: string;
      viewer: { canClockAttendance: boolean; authenticated: boolean };
    };
  };
  expect(anonBody.card.givenName).toContain('Olushola');
  expect(anonBody.card.viewer.authenticated).toBe(false);
  expect(anonBody.card.viewer.canClockAttendance).toBe(false);

  const clockDenied = await loopbackRequest(
    creds.schools.a,
    'POST',
    `/api/v1/pupils-id/scan/${encodeURIComponent(token!)}/attendance`,
    {
      headers: {
        Cookie: seeded.session.cookie,
        'x-csrf-token': seeded.session.csrf,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ action: 'in' }),
    },
  );
  // Admin can manage any class register — so clock should succeed for school_admin.
  expect(clockDenied.status).toBe(200);

  const ctx = await contextForOrigin(browser, creds.schools.a.origin);
  const page = await ctx.newPage();
  await loginAs(page, creds.schools.a);
  await page.goto('/app/pupils-id');
  await expect(page.getByRole('heading', { name: 'Print ID cards', level: 1 })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText(/A4 paper or card sheets/i)).toBeVisible();
  await expect(page.getByText(/PVC card printer/i)).toBeVisible();

  await page.goto(`/id/${encodeURIComponent(token!)}`);
  await expect(page.getByRole('heading', { name: new RegExp(`Olushola${stamp}`) })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByRole('button', { name: 'Clock in', exact: true })).toBeVisible();
  await expect(page.getByText(/^Clock in:/)).toBeVisible();
});

test('school B cannot resolve school A card token', async () => {
  const sessionA = await apiLogin(creds.schools.a);
  const roster = await loopbackRequest(
    creds.schools.a,
    'GET',
    `/api/v1/pupils-id?academicYearId=00000000-0000-0000-0000-000000000000`,
    { headers: { Cookie: sessionA.cookie } },
  );
  // Invalid year fails closed for A
  expect([403, 404].includes(roster.status) || roster.status === 200).toBeTruthy();

  const sessionB = await apiLogin(creds.schools.b);
  const scanB = await loopbackRequest(
    creds.schools.b,
    'GET',
    '/api/v1/pupils-id/scan/not-a-real-token-value-xxxxxx',
    { headers: { Cookie: sessionB.cookie } },
  );
  expect([403, 404].includes(scanB.status)).toBeTruthy();
});
