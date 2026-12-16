/**
 * Local-acceptance API smoke for student profile tabs / bio / fees.
 * Usage: pnpm --filter @myskolos/db exec tsx src/scripts/smoke-student-profile.ts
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
  const csrfBoot = await req('GET', '/api/v1/auth/csrf');
  if (csrfBoot.status !== 200) throw new Error(`csrf ${csrfBoot.status} ${csrfBoot.body}`);
  jar = mergeCookies(jar, csrfBoot.headers['set-cookie']);
  let csrf = (JSON.parse(csrfBoot.body) as { csrfToken: string }).csrfToken;
  const login = await req('POST', '/api/v1/auth/session', {
    headers: {
      'content-type': 'application/json',
      Cookie: jar,
      'x-csrf-token': csrf,
    },
    body: JSON.stringify({ email: admin.email, password: admin.password }),
  });
  jar = mergeCookies(jar, login.headers['set-cookie']);
  if (login.status !== 200) throw new Error(`login ${login.status} ${login.body}`);
  const loginBody = JSON.parse(login.body) as { status?: string };
  if (loginBody.status === 'mfa_required') {
    const csrfMfa = await req('GET', '/api/v1/auth/csrf', { headers: { Cookie: jar } });
    jar = mergeCookies(jar, csrfMfa.headers['set-cookie']);
    csrf = (JSON.parse(csrfMfa.body) as { csrfToken: string }).csrfToken;
    const mfa = await req('POST', '/api/v1/auth/mfa/challenge', {
      headers: {
        'content-type': 'application/json',
        Cookie: jar,
        'x-csrf-token': csrf,
      },
      body: JSON.stringify({ code: totp(admin.totpSecret) }),
    });
    jar = mergeCookies(jar, mfa.headers['set-cookie']);
    if (mfa.status !== 200) throw new Error(`mfa ${mfa.status} ${mfa.body}`);
    const csrfFinal = await req('GET', '/api/v1/auth/csrf', { headers: { Cookie: jar } });
    jar = mergeCookies(jar, csrfFinal.headers['set-cookie']);
    csrf = (JSON.parse(csrfFinal.body) as { csrfToken: string }).csrfToken;
  }
  const h = {
    Cookie: jar,
    'x-csrf-token': csrf,
    'content-type': 'application/json',
  };

  const years = JSON.parse(
    (await req('GET', '/api/v1/school/academic-years', { headers: { Cookie: jar } })).body,
  ) as { academicYears?: Array<{ id: string }> };
  let yearId = years.academicYears?.[0]?.id;
  if (!yearId) {
    const y = await req('POST', '/api/v1/school/academic-years', {
      headers: h,
      body: JSON.stringify({
        name: `AY-SMOKE-${stamp}`,
        startsOn: '2026-09-01',
        endsOn: '2027-07-31',
      }),
    });
    yearId = (JSON.parse(y.body) as { academicYear: { id: string } }).academicYear.id;
  }

  const grades = JSON.parse(
    (await req('GET', '/api/v1/school/grade-levels', { headers: { Cookie: jar } })).body,
  ) as { gradeLevels?: Array<{ id: string }> };
  let gradeId = grades.gradeLevels?.[0]?.id;
  if (!gradeId) {
    const g = await req('POST', '/api/v1/school/grade-levels', {
      headers: h,
      body: JSON.stringify({
        code: `SM${String(stamp).slice(-4)}`,
        displayName: 'Smoke',
        educationStage: 'JSS',
        sequenceNo: Number(String(stamp).slice(-5)),
      }),
    });
    gradeId = (JSON.parse(g.body) as { gradeLevel: { id: string } }).gradeLevel.id;
  }

  const classes = JSON.parse(
    (
      await req('GET', `/api/v1/school/classes?academicYearId=${yearId}`, {
        headers: { Cookie: jar },
      })
    ).body,
  ) as { classes?: Array<{ id: string }> };
  let classId = classes.classes?.[0]?.id;
  if (!classId) {
    const c = await req('POST', '/api/v1/school/classes', {
      headers: h,
      body: JSON.stringify({
        academicYearId: yearId,
        gradeLevelId: gradeId,
        name: `Smoke ${stamp}`,
      }),
    });
    classId = (JSON.parse(c.body) as { class: { id: string } }).class.id;
  }

  const created = await req('POST', '/api/v1/students', {
    headers: h,
    body: JSON.stringify({
      academicYearId: yearId,
      classGroupId: classId,
      givenName: `Smoke${stamp}`,
      familyName: 'Stu',
      dateOfBirth: '2015-01-01',
      guardian: {
        givenName: 'G',
        familyName: 'S',
        relationship: 'parent',
        email: `g.smoke.${stamp}@example.test`,
      },
    }),
  });
  if (created.status !== 201) throw new Error(`create ${created.status} ${created.body}`);
  const studentId = (JSON.parse(created.body) as { student: { id: string } }).student.id;

  const patch = await req('PATCH', `/api/v1/students/${studentId}`, {
    headers: h,
    body: JSON.stringify({
      nationality: 'Nigerian',
      stateOfOrigin: 'Lagos',
      // Ignored — bursary owns these
      transportThisTerm: 'Bus 2',
      libraryBooksOut: 'None',
      hostelThisTerm: 'Day',
      feePaymentRisk: 'low',
      religion: 'Christian',
      notes: 'ok',
    }),
  });
  if (patch.status !== 200) throw new Error(`patch ${patch.status} ${patch.body}`);

  const detail = await req('GET', `/api/v1/students/${studentId}`, {
    headers: { Cookie: jar },
  });
  if (detail.status !== 200) throw new Error(`detail ${detail.status} ${detail.body}`);
  const bundle = JSON.parse(detail.body) as {
    student: { nationality: string; transportThisTerm: string | null };
    capabilities: { canViewFees: boolean; canViewLifeGoals: boolean };
    enrolments: Array<{ isCurrent?: boolean; className?: string }>;
    feePaymentRisk: { effective: string };
  };
  if (bundle.student.nationality !== 'Nigerian') throw new Error('nationality missing');
  if (bundle.student.transportThisTerm === 'Bus 2') {
    throw new Error('bio patch must not overwrite bursary transport');
  }
  if (!bundle.capabilities.canViewFees) throw new Error('canViewFees false');
  if (!bundle.capabilities.canViewLifeGoals) throw new Error('canViewLifeGoals false');
  if (!bundle.enrolments.some((e) => e.isCurrent)) throw new Error('no current enrolment');

  const goal = await req('POST', `/api/v1/students/${studentId}/life-goals`, {
    headers: h,
    body: JSON.stringify({ title: `Smoke goal ${stamp}` }),
  });
  if (goal.status !== 201) throw new Error(`life-goal ${goal.status} ${goal.body}`);

  const accounts = await req('GET', `/api/v1/fees/students/${studentId}/accounts`, {
    headers: { Cookie: jar },
  });
  if (accounts.status !== 200) throw new Error(`fee-accounts ${accounts.status} ${accounts.body}`);

  console.log(
    JSON.stringify(
      {
        ok: true,
        studentId,
        nationality: bundle.student.nationality,
        feeRisk: bundle.feePaymentRisk.effective,
        currentClass: bundle.enrolments.find((e) => e.isCurrent)?.className ?? null,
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
