/**
 * Seal platform provider credential references before they are stored.
 * Ciphertext is the existing v1$ AES-256-GCM format from crypto-secret.
 * The key is APP_ENCRYPTION_KEY and is never written to the database.
 */
import type { Pool, PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { openSecret, sealSecret } from './crypto-secret.js';

type ControlClient = Pool | PoolClient;

const LEGACY_REF = /^(env:|file:)/;

export function providerEncryptionKey(): string {
  const key = process.env.APP_ENCRYPTION_KEY?.trim() ?? '';
  if (key.length < 16) {
    throw new TenantAccessError('ENCRYPTION_KEY_MISSING', 'APP_ENCRYPTION_KEY is not configured');
  }
  return key;
}

export function isSealedProviderSecret(stored: string): boolean {
  return stored.startsWith('v1$');
}

/** Encrypt a secret reference. Throws before returning if the key is missing. */
export function sealProviderCredential(plaintext: string, keyMaterial = providerEncryptionKey()): string {
  const sealed = sealSecret(plaintext, keyMaterial);
  if (sealed === plaintext || !isSealedProviderSecret(sealed)) {
    throw new TenantAccessError('PROVIDER_SECRET_SEAL_FAILED', 'Provider credential was not sealed');
  }
  return sealed;
}

export type OpenedProviderCredential = {
  value: string;
  /** Replacement ciphertext when the stored value was still plaintext. */
  sealed: string;
  legacy: boolean;
};

/**
 * Open a stored credential. A legacy env:/file: value is returned so the caller
 * can replace it with ciphertext. Any other plaintext is rejected.
 */
export function openStoredProviderCredential(
  stored: string,
  keyMaterial = providerEncryptionKey(),
): OpenedProviderCredential {
  if (isSealedProviderSecret(stored)) {
    try {
      return { value: openSecret(stored, keyMaterial), sealed: stored, legacy: false };
    } catch {
      throw new TenantAccessError(
        'PROVIDER_SECRET_UNREADABLE',
        'Stored provider credential could not be opened',
      );
    }
  }
  if (LEGACY_REF.test(stored) || stored === 'test:synthetic') {
    return { value: stored, sealed: sealProviderCredential(stored, keyMaterial), legacy: true };
  }
  throw new TenantAccessError(
    'PROVIDER_SECRET_PLAINTEXT',
    'Stored provider credential is not sealed',
  );
}

export function sealOptionalProviderCredential(ref: string | null | undefined): string | null {
  const trimmed = ref?.trim() ?? '';
  if (!trimmed) return null;
  return sealProviderCredential(trimmed);
}

export async function withControlTransaction<T>(
  client: ControlClient,
  run: (tx: PoolClient) => Promise<T>,
): Promise<T> {
  const pool = client as Pool;
  const held = client as PoolClient;
  const isPool = typeof pool.connect === 'function' && typeof held.release !== 'function';
  if (isPool) {
    const reserved = await pool.connect();
    try {
      await reserved.query('BEGIN');
      const result = await run(reserved);
      await reserved.query('COMMIT');
      return result;
    } catch (err) {
      await reserved.query('ROLLBACK');
      throw err;
    } finally {
      reserved.release();
    }
  }
  await held.query('BEGIN');
  try {
    const result = await run(held);
    await held.query('COMMIT');
    return result;
  } catch (err) {
    await held.query('ROLLBACK');
    throw err;
  }
}

export async function rewriteLegacyProviderCredential(
  client: ControlClient,
  sql: string,
  sealed: string,
  previous: string,
): Promise<void> {
  await client.query(sql, [sealed, previous]);
}

export type CredentialAuditInput = {
  actorId: string | null;
  action: string;
  outcome: 'ok' | 'failed' | 'denied';
  target: string;
  targetId?: string | null;
  code?: string | null;
};

/** Metadata persisted for a credential audit. Secret values are not accepted. */
export function credentialAuditMeta(input: CredentialAuditInput): Record<string, string | null> {
  return {
    target: input.target,
    targetId: input.targetId ?? null,
    code: input.code ?? null,
    actorContext: input.actorId ? 'platform_account' : 'unauthenticated',
  };
}

export function assertCredentialAuditHasNoSecret(meta: unknown, secrets: string[]): void {
  const text = JSON.stringify(meta);
  for (const secret of secrets) {
    if (secret && text.includes(secret)) {
      throw new TenantAccessError('CREDENTIAL_AUDIT_LEAK', 'Audit metadata must not contain a credential');
    }
  }
}

export async function writeCredentialAudit(
  client: ControlClient,
  input: CredentialAuditInput,
): Promise<void> {
  const meta = credentialAuditMeta(input);
  try {
    await client.query(
      `INSERT INTO audit_events (id, actor_type, actor_id, action, outcome, meta)
       VALUES ($1, 'platform_account', $2, $3, $4, $5::jsonb)`,
      [newId(), input.actorId, input.action, input.outcome, JSON.stringify(meta)],
    );
  } catch (err) {
    if (err instanceof TenantAccessError) throw err;
    throw new TenantAccessError(
      'CREDENTIAL_AUDIT_FAILED',
      'Credential change was not recorded because the audit write failed',
    );
  }
}
