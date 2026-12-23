/**
 * Owner-managed infrastructure settings.
 * Saving configuration does not mark a service operational.
 * Off-host recovery and external alert delivery stay false.
 */
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { deriveAppEncryptionKey, openSecret, sealSecret } from './crypto-secret.js';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import type { Pool } from 'pg';

export const INFRA_KEYS = [
  'hosting',
  'dns',
  'backup_destination',
  'secrets_adapter',
  'monitoring',
  'network_egress',
] as const;

export type InfraKey = (typeof INFRA_KEYS)[number];

export type InfraStatus =
  | 'not_configured'
  | 'awaiting_owner'
  | 'saved'
  | 'validation_failed'
  | 'connection_verified'
  | 'operational'
  | 'degraded'
  | 'disabled'
  | 'awaiting_external';

type SettingRow = {
  key: string;
  public_config: Record<string, unknown>;
  sealed_secret: string | null;
  status: string;
  status_detail: string;
  dns_token_matched: boolean;
  endpoint_reachable: boolean;
  off_host_recovery_verified: boolean;
  external_delivery_verified: boolean;
  updated_at: string | Date;
};

function encryptionKey(): string {
  const key = process.env.APP_ENCRYPTION_KEY?.trim() ?? '';
  if (key.length < 16) throw new TenantAccessError('ENCRYPTION_KEY_MISSING', 'APP_ENCRYPTION_KEY is not configured');
  return key;
}

function assertKey(key: string): InfraKey {
  if (!(INFRA_KEYS as readonly string[]).includes(key)) {
    throw new TenantAccessError('INFRA_INVALID', 'Unknown infrastructure setting');
  }
  return key as InfraKey;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TenantAccessError('INFRA_INVALID', 'Configuration must be an object');
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, max = 200): string {
  return String(value ?? '').trim().slice(0, max);
}

export function validateInfraPublic(key: InfraKey, input: Record<string, unknown>): Record<string, unknown> {
  if (key === 'hosting') {
    const provider = text(input.provider, 80);
    const region = text(input.region, 80);
    if (!provider || !region) throw new TenantAccessError('INFRA_INVALID', 'Provider and region are required');
    return { provider, region };
  }
  if (key === 'dns') {
    const primaryDomain = text(input.primaryDomain, 253).toLowerCase();
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(primaryDomain) || primaryDomain.includes('..')) {
      throw new TenantAccessError('INFRA_INVALID', 'Primary domain must be a hostname');
    }
    const verificationToken = text(input.verificationToken, 80) || `ms-${randomUUID()}`;
    return { primaryDomain, verificationToken };
  }
  if (key === 'backup_destination') {
    const mode = text(input.mode, 40);
    if (!['local_rehearsal', 'https'].includes(mode)) {
      throw new TenantAccessError('INFRA_INVALID', 'Backup mode must be local_rehearsal or https');
    }
    const retentionDays = Number(input.retentionDays ?? 30);
    if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650) {
      throw new TenantAccessError('INFRA_INVALID', 'Retention days must be a whole number');
    }
    const endpoint = text(input.endpoint, 300);
    if (mode === 'https' && !endpoint.startsWith('https://')) {
      throw new TenantAccessError('INFRA_INVALID', 'An https backup endpoint must start with https://');
    }
    return { mode, endpoint, retentionDays };
  }
  if (key === 'secrets_adapter') {
    const mode = text(input.mode, 40);
    if (!['local_sealed', 'external'].includes(mode)) {
      throw new TenantAccessError('INFRA_INVALID', 'Secrets mode must be local_sealed or external');
    }
    return { mode, endpoint: text(input.endpoint, 300) };
  }
  if (key === 'monitoring') {
    const optionalNumber = (name: string) => {
      if (input[name] == null || input[name] === '') return null;
      const value = Number(input[name]);
      if (!Number.isFinite(value) || value < 0) {
        throw new TenantAccessError('INFRA_INVALID', `${name} must be a non-negative number or empty`);
      }
      return value;
    };
    const destination = text(input.destination, 40) || 'unset';
    if (!['unset', 'central_email'].includes(destination)) {
      throw new TenantAccessError('INFRA_INVALID', 'Alert destination is not supported');
    }
    const alertEmailRaw = text(input.alertEmail, 254);
    const alertEmail =
      alertEmailRaw && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(alertEmailRaw) ? alertEmailRaw : '';
    return {
      destination,
      ...(alertEmail ? { alertEmail } : {}),
      backupAgeHours: optionalNumber('backupAgeHours'),
      diskFreeMb: optionalNumber('diskFreeMb'),
      certificateDays: optionalNumber('certificateDays'),
      signInSpike: optionalNumber('signInSpike'),
    };
  }
  const allow = Array.isArray(input.allow) ? input.allow.map((item) => text(item, 200)).filter(Boolean) : [];
  if (allow.some((item) => item === '*' || item.includes(' '))) {
    throw new TenantAccessError('INFRA_INVALID', 'Egress entries must be explicit names, not a wildcard');
  }
  return { allow };
}

function view(row: SettingRow) {
  return {
    key: row.key,
    publicConfig: row.public_config ?? {},
    secretConfigured: Boolean(row.sealed_secret),
    status: row.status,
    statusDetail: row.status_detail,
    dnsTokenMatched: row.dns_token_matched,
    endpointReachable: row.endpoint_reachable,
    offHostRecoveryVerified: false,
    externalDeliveryVerified: Boolean(row.external_delivery_verified),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function readMonitoringAlertEmail(pool: Pool): Promise<string | null> {
  const row = await readRow(pool, 'monitoring');
  if (!row) return null;
  const dest = text(row.public_config?.destination, 40);
  if (dest !== 'central_email') return null;
  const email = text(row.public_config?.alertEmail, 254);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email.toLowerCase();
}

export type AlertTestDelivery = {
  delivered: boolean;
  detail: string;
  channel?: 'smtp' | 'outbox' | 'none';
};

async function readRow(pool: Pool, key: InfraKey): Promise<SettingRow | null> {
  const result = await pool.query<SettingRow>(
    `SELECT key, public_config, sealed_secret, status, status_detail, dns_token_matched,
            endpoint_reachable, off_host_recovery_verified, external_delivery_verified, updated_at
     FROM platform_infra_settings WHERE key = $1`,
    [key],
  );
  return result.rows[0] ?? null;
}

async function audit(pool: Pool, actorId: string, action: string, meta: Record<string, unknown>) {
  await pool.query(
    `INSERT INTO audit_events (id, actor_type, actor_id, tenant_id, action, outcome, meta)
     VALUES ($1, 'platform', $2, NULL, $3, 'ok', $4::jsonb)`,
    [newId(), actorId, action, JSON.stringify(meta)],
  );
}

export async function listInfrastructureSettings(pool: Pool) {
  const result = await pool.query<SettingRow>(
    `SELECT key, public_config, sealed_secret, status, status_detail, dns_token_matched,
            endpoint_reachable, off_host_recovery_verified, external_delivery_verified, updated_at
     FROM platform_infra_settings ORDER BY key`,
  );
  const byKey = new Map(result.rows.map((row) => [row.key, view(row)]));
  return INFRA_KEYS.map(
    (key) =>
      byKey.get(key) ?? {
        key,
        publicConfig: {},
        secretConfigured: false,
        status: 'not_configured' as const,
        statusDetail: '',
        dnsTokenMatched: false,
        endpointReachable: false,
        offHostRecoveryVerified: false,
        externalDeliveryVerified: false,
        updatedAt: null,
      },
  );
}

export async function saveInfrastructureSetting(
  pool: Pool,
  input: { actorId: string; key: string; publicConfig: unknown; secret?: string | null },
) {
  const actorId = text(input.actorId, 80);
  if (!actorId) throw new TenantAccessError('INFRA_INVALID', 'Actor required');
  const key = assertKey(input.key);
  const publicConfig = validateInfraPublic(key, asRecord(input.publicConfig));
  const existing = await readRow(pool, key);
  let sealed: string | null = existing?.sealed_secret ?? null;
  if (input.secret != null && text(input.secret, 4000)) {
    sealed = sealSecret(text(input.secret, 4000), encryptionKey());
  }
  await pool.query(
    `INSERT INTO platform_infra_settings
      (key, public_config, sealed_secret, status, status_detail, previous_public_config, previous_sealed_secret, previous_status, updated_by, updated_at)
     VALUES ($1, $2::jsonb, $3, 'saved', 'Configuration saved. No external service was contacted.', $4::jsonb, $5, $6, $7, now())
     ON CONFLICT (key) DO UPDATE SET
       previous_public_config = platform_infra_settings.public_config,
       previous_sealed_secret = platform_infra_settings.sealed_secret,
       previous_status = platform_infra_settings.status,
       public_config = EXCLUDED.public_config,
       sealed_secret = EXCLUDED.sealed_secret,
       status = 'saved',
       status_detail = EXCLUDED.status_detail,
       dns_token_matched = false,
       endpoint_reachable = false,
       off_host_recovery_verified = false,
       external_delivery_verified = false,
       updated_by = EXCLUDED.updated_by,
       updated_at = now()`,
    [
      key,
      JSON.stringify(publicConfig),
      sealed,
      existing ? JSON.stringify(existing.public_config ?? {}) : null,
      existing?.sealed_secret ?? null,
      existing?.status ?? null,
      actorId,
    ],
  );
  await audit(pool, actorId, 'platform.infra.save', { key, status: 'saved' });
  const saved = await readRow(pool, key);
  if (!saved) throw new TenantAccessError('INFRA_INVALID', 'Setting was not saved');
  return view(saved);
}

export async function rollbackInfrastructureSetting(pool: Pool, input: { actorId: string; key: string }) {
  const key = assertKey(input.key);
  const updated = await pool.query(
    `UPDATE platform_infra_settings SET
       public_config = previous_public_config,
       sealed_secret = previous_sealed_secret,
       status = COALESCE(previous_status, 'saved'),
       status_detail = 'Previous configuration restored. No external service was contacted.',
       dns_token_matched = false,
       endpoint_reachable = false,
       updated_by = $2,
       updated_at = now()
     WHERE key = $1 AND previous_public_config IS NOT NULL
     RETURNING key`,
    [key, input.actorId],
  );
  if (!updated.rowCount) throw new TenantAccessError('INFRA_INVALID', 'No previous configuration is stored');
  await audit(pool, input.actorId, 'platform.infra.rollback', { key });
  const row = await readRow(pool, key);
  if (!row) throw new TenantAccessError('INFRA_NOT_FOUND', 'Setting missing after rollback');
  return view(row);
}

export async function verifyInfrastructureSetting(
  pool: Pool,
  input: {
    actorId: string;
    key: string;
    lookupTxt?: (name: string) => Promise<string[]>;
    probeUrl?: (url: string) => Promise<boolean>;
    localPathWritable?: (path: string) => boolean;
  },
) {
  const key = assertKey(input.key);
  const row = await readRow(pool, key);
  if (!row) throw new TenantAccessError('INFRA_NOT_FOUND', 'Save configuration before verification');
  const config = row.public_config ?? {};
  let status: InfraStatus = 'awaiting_external';
  let detail = 'External activation is still required.';
  let dnsTokenMatched = false;
  let endpointReachable = false;

  if (key === 'hosting') {
    detail = 'Provider and region are saved. No production host was contacted.';
  } else if (key === 'dns') {
    const domain = String(config.primaryDomain ?? '');
    const token = String(config.verificationToken ?? '');
    const name = `_myskolos-verify.${domain}`;
    try {
      const records = input.lookupTxt ? await input.lookupTxt(name) : [];
      dnsTokenMatched = records.some((record) => record.trim() === token);
    } catch {
      dnsTokenMatched = false;
    }
    status = dnsTokenMatched ? 'connection_verified' : 'awaiting_external';
    detail = dnsTokenMatched
      ? 'Verification name matched. Certificate issuance was not run.'
      : 'Verification name did not match. Domain ownership is not claimed.';
  } else if (key === 'backup_destination') {
    if (config.mode === 'local_rehearsal') {
      endpointReachable = input.localPathWritable ? input.localPathWritable(String(config.endpoint ?? '')) : false;
      status = endpointReachable ? 'connection_verified' : 'validation_failed';
      detail = endpointReachable
        ? 'Local rehearsal path is writable. This is not off-host recovery.'
        : 'Local rehearsal path is not writable.';
    } else {
      try {
        endpointReachable = input.probeUrl ? await input.probeUrl(String(config.endpoint ?? '')) : false;
      } catch {
        endpointReachable = false;
      }
      status = endpointReachable ? 'connection_verified' : 'awaiting_external';
      detail = endpointReachable
        ? 'Endpoint answered. An off-host restore has not been demonstrated.'
        : 'Endpoint did not answer. Off-host recovery is not verified.';
    }
  } else if (key === 'secrets_adapter') {
    if (config.mode === 'local_sealed') {
      const probe = `probe-${randomUUID()}`;
      const opened = openSecret(sealSecret(probe, encryptionKey()), encryptionKey());
      status = opened === probe ? 'operational' : 'degraded';
      detail = 'Local sealing works. An external key holder has not been tested.';
    } else {
      status = 'awaiting_owner';
      detail = 'An external secret store has not been selected or reached.';
    }
  } else if (key === 'monitoring') {
    status = !config.destination || config.destination === 'unset' ? 'awaiting_owner' : 'awaiting_external';
    detail = 'Thresholds can be saved. No notification was delivered.';
  } else {
    status = 'saved';
    detail = 'Egress names are saved. They have not been applied to a host.';
  }

  await pool.query(
    `UPDATE platform_infra_settings
     SET status = $2, status_detail = $3, dns_token_matched = $4, endpoint_reachable = $5, updated_by = $6, updated_at = now()
     WHERE key = $1`,
    [key, status, detail, dnsTokenMatched, endpointReachable, input.actorId],
  );
  await audit(pool, input.actorId, 'platform.infra.verify', { key, status });
  const updated = await readRow(pool, key);
  if (!updated) throw new TenantAccessError('INFRA_NOT_FOUND', 'Setting missing after verification');
  return view(updated);
}

export async function recordAlertTest(pool: Pool, actorId: string, delivery: AlertTestDelivery) {
  const destRow = await readRow(pool, 'monitoring');
  const hasCentral =
    text(destRow?.public_config?.destination, 40) === 'central_email' &&
    Boolean(text(destRow?.public_config?.alertEmail, 254));
  const status = delivery.delivered
    ? ('connection_verified' as const)
    : hasCentral
      ? ('awaiting_external' as const)
      : ('awaiting_owner' as const);
  await pool.query(
    `INSERT INTO platform_infra_settings (key, public_config, status, status_detail, updated_by)
     VALUES ('monitoring', '{}'::jsonb, 'awaiting_owner', 'No alert destination is configured.', $1)
     ON CONFLICT (key) DO UPDATE SET
       status = $2,
       status_detail = $3,
       external_delivery_verified = $4,
       updated_by = $1,
       updated_at = now()`,
    [actorId, status, delivery.detail.slice(0, 500), delivery.delivered],
  );
  await audit(pool, actorId, 'platform.infra.alert_test', {
    delivered: delivery.delivered,
    channel: delivery.channel ?? 'none',
  });
  return { delivered: delivery.delivered, status, channel: delivery.channel ?? 'none' };
}

export async function recordWorkerHeartbeat(pool: Pool, detail = 'in_process') {
  await pool.query(
    `INSERT INTO worker_heartbeats (id, beat_at, queue_kind, detail)
     VALUES ('worker', now(), 'in_process', $1)
     ON CONFLICT (id) DO UPDATE SET beat_at = now(), detail = EXCLUDED.detail`,
    [detail.slice(0, 200)],
  );
}

export async function readWorkerHeartbeat(pool: Pool) {
  const result = await pool.query<{ beat_at: string | Date }>(
    `SELECT beat_at FROM worker_heartbeats WHERE id = 'worker'`,
  );
  const beat = result.rows[0]?.beat_at;
  if (!beat) return { state: 'unavailable' as const, ageSeconds: null };
  const ageSeconds = Math.max(0, Math.round((Date.now() - new Date(beat).getTime()) / 1000));
  return { state: ageSeconds <= 120 ? ('ok' as const) : ('unavailable' as const), ageSeconds };
}

export function encryptBackupBytes(plain: Buffer, keyMaterial: string): Buffer {
  const key = deriveAppEncryptionKey(keyMaterial);
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from('MSBK'), nonce, tag, enc]);
}

export function decryptBackupBytes(payload: Buffer, keyMaterial: string): Buffer {
  if (payload.subarray(0, 4).toString() !== 'MSBK') {
    throw new TenantAccessError('BACKUP_INVALID', 'Encrypted backup header is missing');
  }
  const nonce = payload.subarray(4, 16);
  const tag = payload.subarray(16, 32);
  const enc = payload.subarray(32);
  const decipher = createDecipheriv('aes-256-gcm', deriveAppEncryptionKey(keyMaterial), nonce);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]);
}

export function retentionCandidates(files: { name: string; ageDays: number }[], retentionDays: number) {
  if (!files.length) return [];
  const newest = Math.min(...files.map((file) => file.ageDays));
  return files.filter((file) => file.ageDays > retentionDays && file.ageDays !== newest);
}

export async function transferEncryptedBackup(
  url: string,
  body: Buffer,
  send: (url: string, init: { method: string; body: Buffer }) => Promise<{ ok: boolean }> = fetch,
) {
  const allowed = url.startsWith('https://') || url.startsWith('http://127.0.0.1');
  if (!allowed) throw new TenantAccessError('INFRA_INVALID', 'Backup transfer must use https, or loopback for a test');
  const response = await send(url, { method: 'PUT', body });
  return response.ok === true;
}
