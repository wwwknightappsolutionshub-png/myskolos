/**
 * Local-acceptance API smoke for Pupils ID QR + attendance clock.
 * Usage: pnpm --filter @myskolos/db exec tsx src/scripts/smoke-pupils-id.ts
 */
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { Secret, TOTP } from 'otpauth';

type Creds = {
  accounts: {
    schoolAAdmin: {
      host: string;
      email: string;
      password: string;
      totpSecret: string;
    };
  };
};

const credPath = join(
  process.env.LOCALAPPDATA ?? process.env.HOME ?? '',
  'MySkolOS',
  'local-acceptance',
  'credentials.json',
);
const creds = JSON.parse(readFileSync(credPath, 'utf8')) as Creds;
const admin = creds.accounts.schoolAAdmin;
const host = admin.host;
const origin = `http://${host}:3000`;

function req(
  method: string,
  path: string,
  opts: { headers?: Record<string, string>; body?: string } = {},
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const r = http.request(
      {
        hostname: '127.0.0.1',
        port: 4000,
        path,
        method,
        headers: { Host: host, Origin: origin, ...(opts.headers ?? {}) },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    r.on('error', reject);
    if (opts.body) r.write(opts.body);
    r.end();
  });
}

function mergeCookies(...parts: Array<string | string[] | undefined>): string {
  const map = new Map<string, string>();
  const ingest = (raw: string) => {
    const segments =
      raw.includes('Path=') || raw.includes('HttpOnly') || raw.includes('Expires=')
        ? [raw.split(';')[0]!.trim()]
        : raw.split(';').map((s) => s.trim());
    for (const pair of segments) {
      if (!pair.includes('=')) continue;
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (!name) continue;
      if (value === '') map.delete(name);
      else map.set(name, `${name}=${value}`);
    }
  };
  for (const p of parts) {
    if (!p) continue;
    if (Array.isArray(p)) for (const item of p) ingest(item);
    else ingest(p);
  }
  return [...map.values()].join('; ');
}

function totp(secret: string): string {
  return new TOTP({
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(secret),
  }).generate();
}

async function main() {
  const stamp = Date.now();
  let jar = '';

  const csrf0 = await req('GET', '/api/v1/auth/csrf');
  if (csrf0.status !== 200) throw new Error(`csrf ${csrf0.status}`);
  jar = mergeCookies(csrf0.headers['set-cookie']);
  const csrfToken = (JSON.parse(csrf0.body) as { csrfToken: string }).csrfToken;

  const login = await req('POST', '/api/v1/auth/session', {
    headers: {
      Cookie: jar,
      'x-csrf-token': csrfToken,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ email: admin.email, password: admin.password }),
  });
  if (login.status !== 200) throw new Error(`login ${login.status} ${login.body}`);
  jar = mergeCookies(jar, login.headers['set-cookie']);

  const loginBody = JSON.parse(login.body) as { status?: string };
  let csrf = csrfToken;
  if (loginBody.status === 'mfa_required') {
    const csrf1 = await req('GET', '/api/v1/auth/csrf', { headers: { Cookie: jar } });
    jar = mergeCookies(jar, csrf1.headers['set-cookie']);
    csrf = (JSON.parse(csrf1.body) as { csrfToken: string }).csrfToken;
    const mfa = await req('POST', '/api/v1/auth/mfa/challenge', {
      headers: {
        Cookie: jar,
        'x-csrf-token': csrf,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ code: totp(admin.totpSecret) }),
    });
    if (mfa.status !== 200) throw new Error(`mfa ${mfa.status} ${mfa.body}`);
    jar = mergeCookies(jar, mfa.headers['set-cookie']);
    const csrf2 = await req('GET', '/api/v1/auth/csrf', { headers: { Cookie: jar } });
    jar = mergeCookies(jar, csrf2.headers['set-cookie']);
    csrf = (JSON.parse(csrf2.body) as { csrfToken: string }).csrfToken;
  }

  const h = {
    Cookie: jar,
    'x-csrf-token': csrf,
    'content-type': 'application/json',
  };

  const years = await req('GET', '/api/v1/school/academic-years', { headers: { Cookie: jar } });
  if (years.status !== 200) throw new Error(`years ${years.status}`);
  const yearList = (JSON.parse(years.body) as { academicYears: Array<{ id: string; isCurrent?: boolean }> })
    .academicYears;
  let yearId = yearList.find((y) => y.isCurrent)?.id ?? yearList[0]?.id;
  if (!yearId) {
    const createdYear = await req('POST', '/api/v1/school/academic-years', {
      headers: h,
      body: JSON.stringify({
        name: `Smoke PID ${stamp}`,
        startsOn: '2026-09-01',
        endsOn: '2027-07-31',
      }),
    });
    if (createdYear.status !== 201) throw new Error(`year create ${createdYear.status}`);
    yearId = (JSON.parse(createdYear.body) as { academicYear: { id: string } }).academicYear.id;
  }

  const classes = await req('GET', `/api/v1/school/classes?academicYearId=${yearId}`, {
    headers: { Cookie: jar },
  });
  if (classes.status !== 200) throw new Error(`classes ${classes.status}`);
  let classId = (JSON.parse(classes.body) as { classes: Array<{ id: string }> }).classes[0]?.id;
  if (!classId) throw new Error('no class available for smoke');

  const student = await req('POST', '/api/v1/students', {
    headers: h,
    body: JSON.stringify({
      academicYearId: yearId,
      classGroupId: classId,
      givenName: `SmokePid${stamp}`,
      familyName: 'Card',
      dateOfBirth: '2015-01-01',
      guardian: {
        givenName: 'G',
        familyName: 'C',
        relationship: 'parent',
        email: `g.pid.smoke.${stamp}@example.test`,
      },
    }),
  });
  if (student.status !== 201) throw new Error(`student ${student.status} ${student.body}`);
  const studentId = (JSON.parse(student.body) as { student: { id: string } }).student.id;

  const issue = await req('POST', '/api/v1/pupils-id/issue', {
    headers: h,
    body: JSON.stringify({ academicYearId: yearId, studentIds: [studentId] }),
  });
  if (issue.status !== 200) throw new Error(`issue ${issue.status} ${issue.body}`);
  const issued = JSON.parse(issue.body) as {
    issued: number;
    cards: Array<{ qrToken: string; cardNumber: string }>;
  };
  if (issued.issued !== 1 || !issued.cards[0]?.qrToken) throw new Error('issue missing token');

  const token = issued.cards[0].qrToken;
  const anon = await req('GET', `/api/v1/pupils-id/scan/${encodeURIComponent(token)}`);
  if (anon.status !== 200) throw new Error(`anon scan ${anon.status} ${anon.body}`);
  const anonCard = JSON.parse(anon.body) as {
    card: { givenName: string; viewer: { canClockAttendance: boolean } };
  };
  if (anonCard.card.givenName !== `SmokePid${stamp}`) throw new Error('anon name mismatch');
  if (anonCard.card.viewer.canClockAttendance) throw new Error('anon must not clock');

  const clockIn = await req('POST', `/api/v1/pupils-id/scan/${encodeURIComponent(token)}/attendance`, {
    headers: h,
    body: JSON.stringify({ action: 'in' }),
  });
  if (clockIn.status !== 200) throw new Error(`clock in ${clockIn.status} ${clockIn.body}`);

  const clockOut = await req('POST', `/api/v1/pupils-id/scan/${encodeURIComponent(token)}/attendance`, {
    headers: h,
    body: JSON.stringify({ action: 'out' }),
  });
  if (clockOut.status !== 200) throw new Error(`clock out ${clockOut.status} ${clockOut.body}`);

  const roster = await req('GET', `/api/v1/pupils-id?academicYearId=${yearId}&limit=100`, {
    headers: { Cookie: jar },
  });
  if (roster.status !== 200) throw new Error(`roster ${roster.status}`);
  const rows = JSON.parse(roster.body) as {
    rows: Array<{ studentId: string; photoDocumentId: string | null; qrToken: string | null }>;
    printContext: { schoolName: string };
  };
  const row = rows.rows.find((r) => r.studentId === studentId);
  if (!row?.qrToken) throw new Error('roster missing qr');

  console.log(
    JSON.stringify(
      {
        ok: true,
        studentId,
        cardNumber: issued.cards[0].cardNumber,
        schoolName: rows.printContext.schoolName,
        scanPath: `/id/${token}`,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
