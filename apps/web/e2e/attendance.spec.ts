import { test, expect } from '@playwright/test';
import { contextForOrigin, loadCreds, loginAs, loopbackRequest, apiLogin } from './helpers';

const creds = loadCreds();
const stamp = Date.now();
const yearName = `AY-Att-${stamp}`;
const className = `ATT ${stamp}`;
/** Africa/Lagos school-day (same rule as `attendanceCalendarToday`). Past calendar days can yield an empty roster. */
const date = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Lagos',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());

test.describe.configure({ mode: 'serial' });

async function seedClassAndStudents() {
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
      code: `A${String(stamp).slice(-4)}`,
      displayName: 'Attendance Grade',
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
  for (const pupil of [
    { givenName: `Ife${stamp}`, familyName: 'One', email: `g1.${stamp}@example.test` },
    { givenName: `Tolu${stamp}`, familyName: 'Two', email: `g2.${stamp}@example.test` },
  ]) {
    const created = await loopbackRequest(creds.schools.a, 'POST', '/api/v1/students', {
      headers: {
        Cookie: session.cookie,
        'x-csrf-token': session.csrf,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        academicYearId: yearId,
        classGroupId: classId,
        givenName: pupil.givenName,
        familyName: pupil.familyName,
        dateOfBirth: '2015-04-12',
        guardian: {
          givenName: 'Guard',
          familyName: pupil.familyName,
          relationship: 'parent',
          email: pupil.email,
        },
      }),
    });
    expect(created.status).toBe(201);
  }
  return { session, classId };
}

test('admin marks daily register; persists after reload with totals', async ({ browser }) => {
  const seeded = await seedClassAndStudents();
  const ctx = await contextForOrigin(browser, creds.schools.a.origin);
  const page = await ctx.newPage();
  await loginAs(page, creds.schools.a);
  await page.goto('/app/attendance');
  await expect(page.getByRole('heading', { name: 'Attendance' })).toBeVisible();
  await page
    .getByLabel('Class', { exact: true })
    .selectOption({ label: `${className} (${yearName})` });
  await page.getByLabel('Register date').fill(date);
  await page.getByRole('button', { name: /Load register/i }).click();
  const registers = page.getByRole('region', { name: 'Registers' });
  await expect(registers.locator('p.ms-att-print-only')).toContainText(
    `MySkolOS attendance · ${className} · ${date}`,
    { timeout: 15_000 },
  );
  await expect(page.getByText(/Ife/)).toBeVisible({ timeout: 15_000 });

  await page.getByRole('radiogroup', { name: new RegExp(`Mark Ife${stamp}`) }).getByRole('radio', { name: 'present' }).click();
  await page.getByRole('radiogroup', { name: new RegExp(`Mark Tolu${stamp}`) }).getByRole('radio', { name: 'absent' }).click();
  await page.getByRole('button', { name: /Save register/i }).click();
  await expect(page.getByText(/Register saved/i)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Present 1/)).toBeVisible();
  await expect(page.getByText(/Absent 1/)).toBeVisible();

  await page.reload();
  await page
    .getByLabel('Class', { exact: true })
    .selectOption({ label: `${className} (${yearName})` });
  await page.getByLabel('Register date').fill(date);
  await page.getByRole('button', { name: /Load register/i }).click();
  await expect(page.getByText(/Present 1/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Absent 1/)).toBeVisible();
  await ctx.close();

  const sessionB = await apiLogin(creds.schools.b);
  const isolated = await loopbackRequest(
    creds.schools.b,
    'GET',
    `/api/v1/attendance/sessions?classGroupId=${seeded.classId}&date=${date}`,
    { headers: { Cookie: sessionB.cookie } },
  );
  expect(isolated.status).toBe(403);
});

test('teacher cannot open or save a register without form-teacher assignment', async ({
  browser,
}) => {
  const ctx = await contextForOrigin(browser, creds.schools.a.origin);
  const page = await ctx.newPage();
  await loginAs(page, creds.schools.aTeacher);
  await page.goto('/app/attendance');
  await expect(
    page.getByText(
      /You can only mark registers for classes where you have an active form-teacher assignment/i,
    ),
  ).toBeVisible();
  await ctx.close();

  const teacher = await apiLogin(creds.schools.aTeacher);
  const save = await loopbackRequest(creds.schools.a, 'PUT', '/api/v1/attendance/sessions', {
    headers: {
      Cookie: teacher.cookie,
      'x-csrf-token': teacher.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      classGroupId: '00000000-0000-4000-8000-000000000099',
      date,
      records: [{ studentId: '00000000-0000-4000-8000-000000000098', status: 'present' }],
    }),
  });
  expect(save.status).toBe(403);
});
