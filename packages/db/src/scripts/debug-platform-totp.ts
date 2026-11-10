/**
 * Lab helper: print current TOTP for platform admin from credentials.json
 * and verify it decrypts against control-plane MFA storage.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import pg from 'pg';
import { TOTP, Secret } from 'otpauth';
import { openSecret } from '../crypto-secret.js';
import { normalizePlatformEmail } from '../platform-auth.js';

function loadDotEnv(): void {
  for (const file of [resolve(process.cwd(), '../../.env'), resolve(process.cwd(), '.env')]) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const i = t.indexOf('=');
      if (i < 0) continue;
      const k = t.slice(0, i);
      if (!(k in process.env)) process.env[k] = t.slice(i + 1);
    }
  }
}

function credPath(): string {
  const base = process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local');
  return join(base, 'MySkolOS', 'local-acceptance', 'credentials.json');
}

async function main() {
  loadDotEnv();
  const creds = JSON.parse(readFileSync(credPath(), 'utf8')) as {
    accounts: { platformAdmin: { email: string; totpSecret: string } };
  };
  const email = normalizePlatformEmail(creds.accounts.platformAdmin.email);
  const fileSecret = creds.accounts.platformAdmin.totpSecret;
  const key = process.env.APP_ENCRYPTION_KEY;
  const controlUrl = process.env.CONTROL_DATABASE_URL;
  if (!key || !controlUrl) throw new Error('APP_ENCRYPTION_KEY and CONTROL_DATABASE_URL required');

  const pool = new pg.Pool({ connectionString: controlUrl });
  const row = await pool.query<{
    id: string;
    secret_ciphertext: string;
    status: string;
    mfa_enabled: boolean;
  }>(
    `SELECT a.id, t.secret_ciphertext, t.status, a.mfa_enabled
     FROM platform_accounts a
     JOIN platform_mfa_totp t ON t.account_id = a.id
     WHERE a.email_normalized = $1`,
    [email],
  );
  if (!row.rows[0]) {
    console.log(JSON.stringify({ ok: false, reason: 'no platform MFA row for email', email }));
    await pool.end();
    return;
  }
  const dbSecret = openSecret(row.rows[0].secret_ciphertext, key);
  const match = dbSecret === fileSecret;
  const totp = new TOTP({
    secret: Secret.fromBase32(dbSecret),
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
  });
  const now = Date.now();
  const codes = {
    prev: totp.generate({ timestamp: now - 30_000 }),
    now: totp.generate({ timestamp: now }),
    next: totp.generate({ timestamp: now + 30_000 }),
  };
  console.log(
    JSON.stringify(
      {
        ok: true,
        email,
        mfaEnabled: row.rows[0].mfa_enabled,
        totpStatus: row.rows[0].status,
        fileMatchesDb: match,
        serverTime: new Date(now).toISOString(),
        codes,
        hint: 'Enter codes.now in the form within ~30s. If fileMatchesDb is false, re-seed or re-add the DB secret to your app.',
      },
      null,
      2,
    ),
  );
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
