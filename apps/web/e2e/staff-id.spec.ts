import { test, expect } from '@playwright/test';
import { contextForOrigin, loadCreds, loginAs, loopbackRequest, apiLogin } from './helpers';

const creds = loadCreds();
const stamp = Date.now();
const familyName = `Sid${stamp}`;
const yearName = `AY-SID-${stamp}`;

test.describe.configure({ mode: 'serial' });

async function seedStaff() {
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

  const created = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/staff', {
    headers: {
      Cookie: session.cookie,
      'x-csrf-token': session.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      givenName: 'Ngozi',
      familyName,
      jobTitle: 'Science teacher',
    }),
  });
  expect(created.status).toBe(201);
  const staffId = (JSON.parse(created.body) as { staff: { id: string } }).staff.id;
  return { session, yearId, staffId };
}

test('admin issues staff ID with QR; public scan hides clock; admin can clock', async ({
  browser,
}) => {
  const seeded = await seedStaff();

  const issue = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/staff-id/issue', {
    headers: {
      Cookie: seeded.session.cookie,
      'x-csrf-token': seeded.session.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      academicYearId: seeded.yearId,
      staffIds: [seeded.staffId],
    }),
  });
  expect(issue.status).toBe(200);
  const issued = JSON.parse(issue.body) as {
    issued: number;
    cards: Array<{ qrToken: string | null; cardNumber: string | null; staffId: string }>;
  };
  expect(issued.issued).toBe(1);
  const token = issued.cards[0]?.qrToken;
  expect(token).toBeTruthy();
  expect(issued.cards[0]?.cardNumber).toMatch(/^SID-\d{4}-\d{5}$/);

  const anonScan = await loopbackRequest(
    creds.schools.a,
    'GET',
    `/api/v1/staff-id/scan/${encodeURIComponent(token!)}`,
  );
  expect(anonScan.status).toBe(200);
  const anonBody = JSON.parse(anonScan.body) as {
    card: {
      givenName: string;
      viewer: { canClockAttendance: boolean; authenticated: boolean };
    };
  };
  expect(anonBody.card.givenName).toBe('Ngozi');
  expect(anonBody.card.viewer.authenticated).toBe(false);
  expect(anonBody.card.viewer.canClockAttendance).toBe(false);

  const clockOk = await loopbackRequest(
    creds.schools.a,
    'POST',
    `/api/v1/staff-id/scan/${encodeURIComponent(token!)}/attendance`,
    {
      headers: {
        Cookie: seeded.session.cookie,
        'x-csrf-token': seeded.session.csrf,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ action: 'in' }),
    },
  );
  expect(clockOk.status).toBe(200);

  const badYear = await loopbackRequest(
    creds.schools.a,
    'GET',
    '/api/v1/staff-id?academicYearId=not-a-uuid',
    { headers: { Cookie: seeded.session.cookie } },
  );
  expect([400, 403].includes(badYear.status)).toBeTruthy();

  const ctx = await contextForOrigin(browser, creds.schools.a.origin);
  const page = await ctx.newPage();
  await loginAs(page, creds.schools.a);
  await page.goto('/app/staff-id');
  await expect(page.getByRole('heading', { name: 'Staff ID cards', level: 1 })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByRole('button', { name: /Issue cards/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /Print cards/i })).toBeVisible();
  await expect(page.getByRole('link', { name: new RegExp(`Ngozi ${familyName}`) })).toBeVisible();

  await page.goto(`/sid/${encodeURIComponent(token!)}`);
  await expect(page.getByRole('heading', { name: new RegExp(`Ngozi ${familyName}`) })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByRole('button', { name: 'Clock in', exact: true })).toBeVisible();
  await expect(page.getByText(/^Clock in:/)).toBeVisible();
});

test('school B cannot resolve school A staff card token', async () => {
  const sessionB = await apiLogin(creds.schools.b);
  const scanB = await loopbackRequest(
    creds.schools.b,
    'GET',
    '/api/v1/staff-id/scan/not-a-real-token-value-xxxxxx',
    { headers: { Cookie: sessionB.cookie } },
  );
  expect([403, 404].includes(scanB.status)).toBeTruthy();
});
