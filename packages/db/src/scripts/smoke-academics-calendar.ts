import { readFileSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { Secret, TOTP } from 'otpauth';

const creds = JSON.parse(
  readFileSync(
    join(process.env.LOCALAPPDATA ?? '', 'MySkolOS', 'local-acceptance', 'credentials.json'),
    'utf8',
  ),
) as {
  accounts: {
    schoolAAdmin: { host: string; email: string; password: string; totpSecret: string };
  };
};
const admin = creds.accounts.schoolAAdmin;
const host = admin.host;
const origin = `http://${host}:3000`;

function req(
  method: string,
  path: string,
  opts: { headers?: Record<string, string>; body?: string } = {},
) {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>(
    (resolve, reject) => {
      const r = http.request(
        {
          hostname: '127.0.0.1',
          port: 4000,
          path,
          method,
          headers: { Host: host, Origin: origin, ...(opts.headers ?? {}) },
        },
        (res) => {
          const c: Buffer[] = [];
          res.on('data', (d) => c.push(d));
          res.on('end', () =>
            resolve({
              status: res.statusCode ?? 0,
              headers: res.headers,
              body: Buffer.concat(c).toString('utf8'),
            }),
          );
        },
      );
      r.on('error', reject);
      if (opts.body) r.write(opts.body);
      r.end();
    },
  );
}

function mergeCookies(...parts: Array<string | string[] | undefined>) {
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
    if (Array.isArray(p)) for (const i of p) ingest(i);
    else ingest(p);
  }
  return [...map.values()].join('; ');
}

async function main() {
  let jar = '';
  const csrfBoot = await req('GET', '/api/v1/auth/csrf');
  jar = mergeCookies(jar, csrfBoot.headers['set-cookie']);
  let csrf = (JSON.parse(csrfBoot.body) as { csrfToken: string }).csrfToken;
  const login = await req('POST', '/api/v1/auth/session', {
    headers: { 'content-type': 'application/json', Cookie: jar, 'x-csrf-token': csrf },
    body: JSON.stringify({ email: admin.email, password: admin.password }),
  });
  jar = mergeCookies(jar, login.headers['set-cookie']);
  if ((JSON.parse(login.body) as { status?: string }).status === 'mfa_required') {
    const c2 = await req('GET', '/api/v1/auth/csrf', { headers: { Cookie: jar } });
    jar = mergeCookies(jar, c2.headers['set-cookie']);
    csrf = (JSON.parse(c2.body) as { csrfToken: string }).csrfToken;
    const mfa = await req('POST', '/api/v1/auth/mfa/challenge', {
      headers: { 'content-type': 'application/json', Cookie: jar, 'x-csrf-token': csrf },
      body: JSON.stringify({
        code: new TOTP({
          algorithm: 'SHA1',
          digits: 6,
          period: 30,
          secret: Secret.fromBase32(admin.totpSecret),
        }).generate(),
      }),
    });
    jar = mergeCookies(jar, mfa.headers['set-cookie']);
    if (mfa.status !== 200) throw new Error(`mfa ${mfa.status} ${mfa.body}`);
    const c3 = await req('GET', '/api/v1/auth/csrf', { headers: { Cookie: jar } });
    jar = mergeCookies(jar, c3.headers['set-cookie']);
    csrf = (JSON.parse(c3.body) as { csrfToken: string }).csrfToken;
  }

  const yearsRes = await req('GET', '/api/v1/school/academic-years', {
    headers: { Cookie: jar },
  });
  const list = (
    JSON.parse(yearsRes.body) as {
      academicYears: Array<{
        id: string;
        name: string;
        status: string;
        isCurrent: boolean;
        startsOn: string;
        endsOn: string;
      }>;
    }
  ).academicYears;
  const activeCount = list.filter((y) => y.status === 'active').length;
  console.log(
    JSON.stringify(
      {
        years: list.map((y) => ({
          name: y.name,
          status: y.status,
          isCurrent: y.isCurrent,
        })),
        activeCount,
      },
      null,
      2,
    ),
  );
  if (activeCount > 1) throw new Error(`expected <=1 active year, got ${activeCount}`);

  const stamp = Date.now();
  const create = await req('POST', '/api/v1/school/academic-years', {
    headers: { Cookie: jar, 'x-csrf-token': csrf, 'content-type': 'application/json' },
    body: JSON.stringify({
      name: `Disposable ${stamp}`,
      startsOn: '2028-01-01',
      endsOn: '2028-12-31',
      status: 'draft',
    }),
  });
  if (create.status !== 201) throw new Error(`create ${create.status} ${create.body}`);
  const id = (JSON.parse(create.body) as { academicYear: { id: string } }).academicYear.id;
  const del = await req('DELETE', `/api/v1/school/academic-years/${id}`, {
    headers: { Cookie: jar, 'x-csrf-token': csrf },
  });
  console.log(JSON.stringify({ deleteStatus: del.status, deleteBody: del.body }, null, 2));
  if (del.status !== 200) throw new Error(`delete failed ${del.status}`);
  console.log('SMOKE_OK');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
