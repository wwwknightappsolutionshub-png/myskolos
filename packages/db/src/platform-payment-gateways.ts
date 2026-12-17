/**
 * Control-plane payment gateway credentials (Phase A 2026-12-17).
 * API secrets sealed with v1$; never returned on public reads.
 */
import type { Pool, PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import {
  openStoredProviderCredential,
  rewriteLegacyProviderCredential,
  sealOptionalProviderCredential,
  withControlTransaction,
  writeCredentialAudit,
  type CredentialAuditInput,
} from './provider-credential-security.js';

export const PLATFORM_GATEWAY_PROVIDERS = ['bachs', 'flutterwave', 'stripe', 'nomba'] as const;
export type PlatformGatewayProvider = (typeof PLATFORM_GATEWAY_PROVIDERS)[number];
export const PLATFORM_GATEWAY_MODES = ['test', 'live'] as const;
export type PlatformGatewayMode = (typeof PLATFORM_GATEWAY_MODES)[number];
export const PLATFORM_GATEWAY_STATUSES = ['disabled', 'ready', 'test_failed'] as const;
export type PlatformGatewayStatus = (typeof PLATFORM_GATEWAY_STATUSES)[number];

export type PlatformPaymentGatewayPublic = {
  id: string;
  provider: PlatformGatewayProvider;
  mode: PlatformGatewayMode;
  status: PlatformGatewayStatus;
  publicKey: string | null;
  apiSecretConfigured: boolean;
  webhookSecretConfigured: boolean;
  isDefault: boolean;
  lastTestAt: string | null;
  lastTestOutcome: string | null;
  updatedAt: string;
};

export type PlatformPaymentGatewayInternal = PlatformPaymentGatewayPublic & {
  apiSecret: string | null;
  webhookSecret: string | null;
};

function mapPublic(row: Record<string, unknown>): PlatformPaymentGatewayPublic {
  return {
    id: String(row.id),
    provider: row.provider as PlatformGatewayProvider,
    mode: row.mode as PlatformGatewayMode,
    status: row.status as PlatformGatewayStatus,
    publicKey: row.public_key == null ? null : String(row.public_key),
    apiSecretConfigured: Boolean(row.api_secret_ciphertext),
    webhookSecretConfigured: Boolean(row.webhook_secret_ciphertext),
    isDefault: Boolean(row.is_default),
    lastTestAt: row.last_test_at ? new Date(String(row.last_test_at)).toISOString() : null,
    lastTestOutcome: row.last_test_outcome == null ? null : String(row.last_test_outcome),
    updatedAt: row.updated_at ? new Date(String(row.updated_at)).toISOString() : new Date(0).toISOString(),
  };
}

async function revealCiphertext(
  pool: Pool,
  column: 'api_secret_ciphertext' | 'webhook_secret_ciphertext',
  stored: unknown,
): Promise<string | null> {
  if (stored == null || String(stored).trim() === '') return null;
  const raw = String(stored);
  const opened = openStoredProviderCredential(raw);
  if (opened.legacy) {
    await rewriteLegacyProviderCredential(
      pool,
      `UPDATE platform_payment_gateways SET ${column} = $1, updated_at = now() WHERE ${column} = $2`,
      opened.sealed,
      raw,
    );
  }
  return opened.value;
}

export async function listPlatformPaymentGateways(pool: Pool): Promise<PlatformPaymentGatewayPublic[]> {
  const result = await pool.query(
    `SELECT id, provider, mode, status, public_key, api_secret_ciphertext, webhook_secret_ciphertext,
            is_default, last_test_at, last_test_outcome, updated_at
     FROM platform_payment_gateways
     ORDER BY provider, mode`,
  );
  return result.rows.map((r) => mapPublic(r as Record<string, unknown>));
}

export async function getPlatformPaymentGatewayInternal(
  pool: Pool,
  id: string,
): Promise<PlatformPaymentGatewayInternal | null> {
  const result = await pool.query(`SELECT * FROM platform_payment_gateways WHERE id = $1`, [id]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  const pub = mapPublic(row);
  const apiSecret = await revealCiphertext(pool, 'api_secret_ciphertext', row.api_secret_ciphertext);
  const webhookSecret = await revealCiphertext(
    pool,
    'webhook_secret_ciphertext',
    row.webhook_secret_ciphertext,
  );
  return { ...pub, apiSecret, webhookSecret };
}

export async function getDefaultPlatformPaymentGateway(
  pool: Pool,
): Promise<PlatformPaymentGatewayInternal | null> {
  const result = await pool.query(
    `SELECT * FROM platform_payment_gateways WHERE is_default = true LIMIT 1`,
  );
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  return getPlatformPaymentGatewayInternal(pool, String(row.id));
}

function assertProvider(p: string): PlatformGatewayProvider {
  if (!(PLATFORM_GATEWAY_PROVIDERS as readonly string[]).includes(p)) {
    throw new TenantAccessError('GATEWAY_PROVIDER_INVALID', 'Unknown payment gateway provider');
  }
  return p as PlatformGatewayProvider;
}

function assertMode(m: string): PlatformGatewayMode {
  if (!(PLATFORM_GATEWAY_MODES as readonly string[]).includes(m)) {
    throw new TenantAccessError('GATEWAY_MODE_INVALID', 'mode must be test or live');
  }
  return m as PlatformGatewayMode;
}

export async function upsertPlatformPaymentGateway(
  pool: Pool,
  input: {
    actorId: string;
    provider: PlatformGatewayProvider;
    mode: PlatformGatewayMode;
    status?: PlatformGatewayStatus;
    publicKey?: string | null;
    apiSecret?: string | null | undefined;
    webhookSecret?: string | null | undefined;
  },
): Promise<PlatformPaymentGatewayPublic> {
  const provider = assertProvider(input.provider);
  const mode = assertMode(input.mode);
  const auditBase: Omit<CredentialAuditInput, 'outcome'> = {
    actorId: input.actorId,
    action: 'platform.payment_gateway.upsert',
    target: `gateway:${provider}:${mode}`,
  };

  return withControlTransaction(pool, async (tx) => {
    const existing = await tx.query(
      `SELECT id, api_secret_ciphertext, webhook_secret_ciphertext FROM platform_payment_gateways
       WHERE provider = $1 AND mode = $2`,
      [provider, mode],
    );
    let apiCipher = existing.rows[0]?.api_secret_ciphertext as string | null | undefined;
    let whCipher = existing.rows[0]?.webhook_secret_ciphertext as string | null | undefined;

    if (input.apiSecret !== undefined) {
      const trimmed = input.apiSecret?.trim() ?? '';
      if (trimmed && (trimmed.startsWith('sk_') || trimmed.includes('Bearer'))) {
        throw new TenantAccessError(
          'GATEWAY_SECRET_INVALID',
          'Paste API keys in the platform UI only — do not store raw bearer tokens in logs',
        );
      }
      apiCipher = trimmed ? sealOptionalProviderCredential(trimmed) : null;
    }
    if (input.webhookSecret !== undefined) {
      const trimmed = input.webhookSecret?.trim() ?? '';
      whCipher = trimmed ? sealOptionalProviderCredential(trimmed) : null;
    }

    const status = input.status ?? (apiCipher ? 'ready' : 'disabled');
    const publicKey =
      input.publicKey !== undefined ? input.publicKey?.trim() || null : undefined;

    const id = existing.rows[0] ? String(existing.rows[0].id) : newId();

    if (existing.rows[0]) {
      await tx.query(
        `UPDATE platform_payment_gateways SET
           status = $2,
           public_key = CASE WHEN $3::boolean THEN $4 ELSE public_key END,
           api_secret_ciphertext = COALESCE($5, api_secret_ciphertext),
           webhook_secret_ciphertext = COALESCE($6, webhook_secret_ciphertext),
           updated_at = now(),
           updated_by_platform_account_id = $7
         WHERE id = $1`,
        [
          id,
          status,
          input.publicKey !== undefined,
          publicKey ?? null,
          input.apiSecret !== undefined ? apiCipher ?? null : null,
          input.webhookSecret !== undefined ? whCipher ?? null : null,
          input.actorId,
        ],
      );
    } else {
      await tx.query(
        `INSERT INTO platform_payment_gateways (
           id, provider, mode, status, public_key, api_secret_ciphertext, webhook_secret_ciphertext,
           updated_by_platform_account_id
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [id, provider, mode, status, publicKey ?? null, apiCipher ?? null, whCipher ?? null, input.actorId],
      );
    }

    await writeCredentialAudit(tx, { ...auditBase, outcome: 'ok', targetId: id });
    const listed = await listPlatformPaymentGateways(pool);
    return listed.find((g) => g.id === id)!;
  });
}

export async function setDefaultPlatformPaymentGateway(
  pool: Pool,
  input: { actorId: string; gatewayId: string },
): Promise<PlatformPaymentGatewayPublic[]> {
  const gw = await pool.query(`SELECT id, provider, mode FROM platform_payment_gateways WHERE id = $1`, [
    input.gatewayId,
  ]);
  if (!gw.rows[0]) {
    throw new TenantAccessError('GATEWAY_NOT_FOUND', 'Gateway row not found');
  }
  await withControlTransaction(pool, async (tx) => {
    await tx.query(`UPDATE platform_payment_gateways SET is_default = false WHERE is_default = true`);
    await tx.query(`UPDATE platform_payment_gateways SET is_default = true, updated_at = now() WHERE id = $1`, [
      input.gatewayId,
    ]);
    await writeCredentialAudit(tx, {
      actorId: input.actorId,
      action: 'platform.payment_gateway.set_default',
      outcome: 'ok',
      target: 'platform_payment_gateways',
      targetId: input.gatewayId,
    });
  });
  return listPlatformPaymentGateways(pool);
}

export async function recordGatewayTestOutcome(
  client: Pool | PoolClient,
  gatewayId: string,
  outcome: 'ok' | 'failed',
  detail: string,
): Promise<void> {
  const status: PlatformGatewayStatus = outcome === 'ok' ? 'ready' : 'test_failed';
  await client.query(
    `UPDATE platform_payment_gateways
     SET status = $2, last_test_at = now(), last_test_outcome = $3, updated_at = now()
     WHERE id = $1`,
    [gatewayId, status, detail.slice(0, 500)],
  );
}