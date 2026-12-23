import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { demoTenantSecretsDir } from './tenant-secret-ref.js';

/**
 * Resolve a secret_ref.
 * Supported local forms:
 * - env:VAR_NAME
 * - file:/absolute/or/relative/path
 * Never accept raw connection strings from HTTP clients.
 */
export function resolveSecretRef(secretRef: string, env: NodeJS.ProcessEnv = process.env): string {
  if (secretRef.startsWith('env:')) {
    const key = secretRef.slice(4);
    const value = env[key];
    if (!value) {
      throw new Error(`Secret env var missing for ref`);
    }
    return value;
  }
  if (secretRef.startsWith('file:')) {
    const filePath = secretRef.slice(5);
    if ((env.NODE_ENV ?? 'development') === 'production') {
      const allowedRoot = demoTenantSecretsDir(env);
      if (!allowedRoot) {
        throw new Error('file secret_ref requires DEMO_CREDENTIALS_PATH in production');
      }
      const absFile = resolve(filePath);
      const absRoot = resolve(allowedRoot);
      if (!absFile.startsWith(`${absRoot}${resolve.sep}`) && absFile !== absRoot) {
        throw new Error('Secret file path outside allowed tenant secrets directory');
      }
    }
    if (!existsSync(filePath)) {
      throw new Error(`Secret file missing for ref`);
    }
    return readFileSync(filePath, 'utf8').trim();
  }
  // Local-dev only: password:xxx stored in registry for disposable lab DBs.
  // Production must use env: or file: (ADR-016).
  if (secretRef.startsWith('password:')) {
    if ((env.NODE_ENV ?? 'development') === 'production') {
      throw new Error('Inline password secret_ref forbidden in production');
    }
    return secretRef.slice('password:'.length);
  }
  throw new Error('Unsupported secret_ref scheme');
}

export function buildTenantDatabaseUrl(opts: {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}): string {
  const enc = encodeURIComponent;
  return `postgres://${enc(opts.user)}:${enc(opts.password)}@${opts.host}:${opts.port}/${enc(opts.database)}`;
}
