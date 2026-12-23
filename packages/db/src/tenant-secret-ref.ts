import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ProvisioningError } from './errors.js';

export function isDemoSyntheticSeedEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    env.DEMO_VPS_SEED === '1' &&
    env.DEMO_SEED_SYNTHETIC_ACK === 'I_ACCEPT_SYNTHETIC_DEMO_ONLY'
  );
}

export function demoTenantSecretsDir(env: NodeJS.ProcessEnv = process.env): string | null {
  const explicit = env.DEMO_TENANT_SECRETS_DIR?.trim();
  if (explicit) return explicit;
  const creds = env.DEMO_CREDENTIALS_PATH?.trim();
  if (!creds) return null;
  const base = creds.endsWith('.json') ? dirname(creds) : creds;
  return join(base, 'tenant-db-secrets');
}

function writeSecretFile(slug: string, password: string, env: NodeJS.ProcessEnv): string {
  const dir = demoTenantSecretsDir(env);
  if (!dir) {
    throw new ProvisioningError(
      'DEMO_CREDENTIALS_PATH_MISSING',
      'DEMO_CREDENTIALS_PATH is required to store tenant DB secrets in production demo mode',
    );
  }
  if (!/^[a-z0-9-]+$/.test(slug)) {
    throw new ProvisioningError('INVALID_SLUG', 'Invalid tenant slug for secret file');
  }
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${slug}.secret`);
  writeFileSync(file, password, { encoding: 'utf8', mode: 0o600 });
  try {
    chmodSync(file, 0o600);
  } catch {
    /* best-effort on Windows */
  }
  return file;
}

/**
 * Production demo VPS: file: refs under DEMO_CREDENTIALS_PATH.
 * Non-production lab: inline password: refs (ADR-016 local only).
 */
export function buildTenantSecretRef(slug: string, password: string): string {
  const env = process.env;
  if ((env.NODE_ENV ?? 'development') === 'production') {
    if (!isDemoSyntheticSeedEnv(env)) {
      throw new ProvisioningError(
        'INLINE_TENANT_SECRET_FORBIDDEN',
        'Production tenant provisioning requires file: or env: secret_ref (synthetic demo: set DEMO_VPS_SEED and DEMO_SEED_SYNTHETIC_ACK)',
      );
    }
    const file = writeSecretFile(slug, password, env);
    return `file:${file}`;
  }
  return `password:${password}`;
}

/** Upgrade legacy password: refs after demo seed on a production API host. */
export function healInlineTenantSecretRef(slug: string, secretRef: string): string | null {
  if (!secretRef.startsWith('password:')) return null;
  if ((process.env.NODE_ENV ?? 'development') !== 'production') return null;
  if (!isDemoSyntheticSeedEnv()) return null;
  const password = secretRef.slice('password:'.length);
  if (!password) return null;
  const file = writeSecretFile(slug, password, process.env);
  return `file:${file}`;
}