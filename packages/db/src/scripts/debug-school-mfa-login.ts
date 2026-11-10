/**
 * Lab: exercise school A MFA verify against the tenant DB (no HTTP).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import pg from 'pg';
import { TOTP, Secret } from 'otpauth';
import { TenantConnectionManager, parsePgUrl } from '../connection-manager.js';
import type { TenantRecord } from '../registry.js';
import {
  createMfaChallenge,
  verifyMfaChallengeTotp,
  generateTotpCodeForTests,
} from '../mfa.js';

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
  const key = process.env.APP_ENCRYPTION_KEY;
  const controlUrl = process.env.CONTROL_DATABASE_URL;
  if (!key || !controlUrl) throw new Error('missing env');
  const creds = JSON.parse(readFileSync(credPath(), 'utf8')) as {
    accounts: { schoolAAdmin: { email: string; totpSecret: string; tenantId: string } };
  };
  const admin = creds.accounts.schoolAAdmin;
  const email = admin.email.trim().toLowerCase();
  const control = new pg.Pool({ connectionString: controlUrl });
  const tenantRow = await control.query(
    `SELECT id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref, schema_version
     FROM tenants WHERE id = $1`,
    [admin.tenantId],
  );
  const row = tenantRow.rows[0];
  if (!row) throw new Error('tenant missing');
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
    lifecycleState: row.lifecycle_state,
    primaryHost: row.primary_host,
    dbName: row.db_name,
    dbRole: row.db_role,
    secretRef: row.secret_ref,
    schemaVersion: row.schema_version,
  };

  try {
    const result = await connections.withTenantClient(tenant, async (client) => {
      const acc = await client.query<{ id: string }>(
        `SELECT id FROM school_accounts WHERE email_normalized = $1`,
        [email],
      );
      const accountId = acc.rows[0]?.id;
      if (!accountId) throw new Error('account missing');
      const challenge = await createMfaChallenge(client, accountId);
      const codeFromFile = generateTotpCodeForTests(admin.totpSecret);
      const codeFromOtpauth = new TOTP({
        algorithm: 'SHA1',
        digits: 6,
        period: 30,
        secret: Secret.fromBase32(admin.totpSecret),
      }).generate();
      try {
        const verified = await verifyMfaChallengeTotp(client, {
          challengeToken: challenge.token,
          code: codeFromFile,
          encryptionKey: key,
        });
        return {
          ok: true,
          accountId: verified.accountId,
          codeFromFile,
          codeFromOtpauth,
          codesMatch: codeFromFile === codeFromOtpauth,
        };
      } catch (err) {
        return {
          ok: false,
          codeFromFile,
          codeFromOtpauth,
          errorName: err instanceof Error ? err.constructor.name : typeof err,
          errorCode: (err as { code?: string })?.code,
          errorMessage: err instanceof Error ? err.message : String(err),
        };
      }
    });
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await connections.closeAll();
    await control.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
