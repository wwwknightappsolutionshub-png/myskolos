#!/usr/bin/env node
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import http from 'node:http';

const require = createRequire(join(process.cwd(), 'packages/db/package.json'));
const { Secret, TOTP } = require('otpauth');

for (const f of ['.env']) {
  if (!existsSync(f)) continue;
  for (const line of readFileSync(f, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 1) continue;
    const k = t.slice(0, i);
    if (!process.env[k]) process.env[k] = t.slice(i + 1);
  }
}

const j = JSON.parse(
  readFileSync(join(process.env.LOCALAPPDATA, 'MySkolOS/local-acceptance/credentials.json'), 'utf8'),
);
const a = j.accounts.schoolAAdmin;
const host = `${a.host}:3000`;
const origin = `http://${host}`;

function request(path, opts = {}) {
  const method = opts.method || 'GET';
  const headers = { ...(opts.headers || {}) };
  const cookieJar = opts.cookieJar || [];
  return new Promise((resolve, reject) => {
    const h = { ...headers, origin, 'x-forwarded-host': host, 'x-forwarded-proto': 'http' };
    if (cookieJar.length) h.cookie = cookieJar.join('; ');
    const data = opts.body ? Buffer.from(JSON.stringify(opts.body)) : undefined;
    if (data) {
      h['content-type'] = 'application/json';
      h['content-length'] = String(data.length);
    }
    const req = http.request(
      { hostname: '127.0.0.1', port: 4000, path, method, headers: h },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          const set = (res.headers['set-cookie'] || []).map((c) => c.split(';')[0]);
          let json = null;
          try {
            json = JSON.parse(raw);
          } catch {
            /* ignore */
          }
          resolve({ status: res.statusCode, raw, json, setCookie: set });
        });
      },
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

function mergeCookies(jar, setCookie) {
  for (const c of setCookie) {
    const name = c.split('=')[0];
    const idx = jar.findIndex((x) => x.startsWith(`${name}=`));
    if (idx >= 0) jar[idx] = c;
    else jar.push(c);
  }
}

const jar = [];
const csrf1 = await request('/api/v1/auth/csrf');
mergeCookies(jar, csrf1.setCookie);
const login = await request('/api/v1/auth/session', {
  method: 'POST',
  headers: { 'x-csrf-token': csrf1.json.csrfToken },
  body: { email: a.email, password: a.password },
  cookieJar: jar,
});
mergeCookies(jar, login.setCookie);
console.log('login', login.status, login.json);
console.log('jar', jar.map((c) => c.split('=')[0]));

const code = new TOTP({
  algorithm: 'SHA1',
  digits: 6,
  period: 30,
  secret: Secret.fromBase32(a.totpSecret),
}).generate();

const csrf2 = await request('/api/v1/auth/csrf', { cookieJar: jar });
mergeCookies(jar, csrf2.setCookie);
const mfa = await request('/api/v1/auth/mfa/challenge', {
  method: 'POST',
  headers: { 'x-csrf-token': csrf2.json.csrfToken },
  body: { code },
  cookieJar: jar,
});
console.log('code', code);
console.log('mfa', mfa.status, mfa.raw);
