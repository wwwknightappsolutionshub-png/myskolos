/**
 * Lab helper: current TOTP for school A admin from credentials.json + tenant DB.
 * Does not print the base32 secret unless --print-secret is passed.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import pg from 'pg';
import { TOTP, Secret } from 'otpauth';
import { openSecret } from '../crypto-secret.js';
import { TenantConnectionManager, parsePgUrl } from '../connection-manager.js';
import type { TenantRecord } from '../registry.js';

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
  const printSecret = process.argv.includes('--print-secret');
  const creds = JSON.parse(readFileSync(credPath(), 'utf8')) as {
    accounts: {
      schoolAAdmin: { email: string; totpSecret: string; tenantId: string; host: string };
    };
  };
  const admin = creds.accounts.schoolAAdmin;
  const email = admin.email.trim().toLowerCase();
  const fileSecret = admin.totpSecret;
  const key = process.env.APP_ENCRYPTION_KEY;
  const controlUrl = process.env.CONTROL_DATABASE_URL;
  if (!key || !controlUrl) throw new Error('APP_ENCRYPTION_KEY and CONTROL_DATABASE_URL required');

  const control = new pg.Pool({ connectionString: controlUrl });
  const tenantRow = await control.query<{
    id: string;
    slug: string;
    display_name: string;
    lifecycle_state: string;
    primary_host: string;
    db_name: string;
    db_role: string;
    secret_ref: string;
    schema_version: string | null;
  }>(
    `SELECT id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref, schema_version
     FROM tenants WHERE id = $1`,
    [admin.tenantId],
  );
  const row = tenantRow.rows[0];
  if (!row) {
    console.log(JSON.stringify({ ok: false, reason: 'tenant not found', tenantId: admin.tenantId }));
    await control.end();
    return;
  }
  const { host, port } = parsePgUrl(controlUrl);
  const connections = new TenantConnectionManager({
    poolCacheMax: 4,
    maxPerTenant: 2,
    idleTimeoutMs: 10_000,
    connectionTimeoutMs: 5_000,
    pgHost: host,
    pgPort: port,
  });
  const tenant: TenantRecord = {
    id: row.id,
    slug: row.slug,
    displayName: row.display_name,
    lifecycleState: row.lifecycle_state as TenantRecord['lifecycleState'],
    primaryHost: row.primary_host,
    dbName: row.db_name,
    dbRole: row.db_role,
    secretRef: row.secret_ref,
    schemaVersion: row.schema_version,
  };

  const mfa = await connections.withTenantClient(tenant, async (client) => {
    const r = await client.query<{
      id: string;
      secret_ciphertext: string;
      status: string;
      mfa_enabled: boolean;
    }>(
      `SELECT a.id, t.secret_ciphertext, t.status, a.mfa_enabled
       FROM school_accounts a
       JOIN account_mfa_totp t ON t.account_id = a.id
       WHERE a.email_normalized = $1`,
      [email],
    );
    return r.rows[0] ?? null;
  });
  await connections.closeAll();
  await control.end();

  if (!mfa) {
    console.log(JSON.stringify({ ok: false, reason: 'no school MFA row', email, host: admin.host }));
    return;
  }
  const dbSecret = openSecret(mfa.secret_ciphertext, key);
  const match = dbSecret === fileSecret;
  const totp = new TOTP({
    secret: Secret.fromBase32(dbSecret),
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
  });
  const now = Date.now();
  console.log(
    JSON.stringify(
      {
        ok: true,
        email,
        host: admin.host,
        loginUrl: `http://${admin.host}:3000/login`,
        mfaEnabled: mfa.mfa_enabled,
        totpStatus: mfa.status,
        fileMatchesDb: match,
        serverTime: new Date(now).toISOString(),
        codes: {
          prev: totp.generate({ timestamp: now - 30_000 }),
          now: totp.generate({ timestamp: now }),
          next: totp.generate({ timestamp: now + 30_000 }),
        },
        ...(printSecret ? { totpSecret: dbSecret } : {}),
        hint: match
          ? 'DB matches credentials.json. Delete old authenticator entries and add this totpSecret (use --print-secret). Enter codes.now within ~30s.'
          : 'DB secret differs from credentials.json — use --print-secret / re-seed. Do not trust the file secret until they match.',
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
