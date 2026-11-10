#!/usr/bin/env node
/** Lab only: print the current 6-digit TOTP for School A admin (no authenticator needed). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(join(process.cwd(), 'packages/db/package.json'));
const { Secret, TOTP } = require('otpauth');
const credPath =
  process.env.LOCAL_ACCEPTANCE_CREDENTIALS ||
  join(process.env.LOCALAPPDATA || '', 'MySkolOS', 'local-acceptance', 'credentials.json');
const j = JSON.parse(readFileSync(credPath, 'utf8'));
const a = j.accounts.schoolAAdmin;
const totp = new TOTP({
  algorithm: 'SHA1',
  digits: 6,
  period: 30,
  secret: Secret.fromBase32(a.totpSecret),
});
const code = totp.generate();
const secLeft = 30 - (Math.floor(Date.now() / 1000) % 30);
process.stdout.write(
  [
    `login: ${a.loginUrl}`,
    `email: ${a.email}`,
    `password: ${a.password}`,
    `code_now: ${code}  (valid ~${secLeft}s)`,
    `totpSecret: ${a.totpSecret}`,
    '',
  ].join('\n'),
);
