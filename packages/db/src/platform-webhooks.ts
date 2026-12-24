import { lookup } from 'node:dns/promises';
import type { Pool } from 'pg';
import { boundedInt } from './bounded-int.js';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { sealSecret } from './crypto-secret.js';

export const PLATFORM_WEBHOOK_EVENT_TYPES = [
  'platform.ping',
  'tenant.lifecycle',
  'subscription.status',
  'support.ticket.opened',
  'usage.rollup.failed',
] as const;

export type PlatformWebhookEventType = (typeof PLATFORM_WEBHOOK_EVENT_TYPES)[number];

export type PlatformWebhookEndpoint = {
  id: string;
  code: string;
  label: string;
  targetUrl: string;
  eventTypes: string[];
  tenantId: string | null;
  status: 'enabled' | 'disabled';
  signingSecretConfigured: boolean;
  createdAt: string;
  updatedAt: string;
};

export type PlatformWebhookDelivery = {
  id: string;
  endpointId: string;
  eventType: string;
  deliveryStatus: 'pending' | 'success' | 'failed' | 'skipped_lab';
  httpStatus: number | null;
  attempt: number;
  errorCode: string;
  payloadMeta: Record<string, unknown>;
  createdAt: string;
};

function encryptionKey(): string {
  const k = process.env.APP_ENCRYPTION_KEY?.trim();
  if (!k || k.length < 16) {
    throw new TenantAccessError('ENCRYPTION_KEY_REQUIRED', 'APP_ENCRYPTION_KEY required for webhook secrets');
  }
  return k;
}

async function writeAudit(
  pool: Pool,
  input: {
    actorId: string;
    tenantId?: string | null;
    action: string;
    outcome: string;
    meta?: Record<string, unknown>;
  },
): Promise<void> {
  await pool.query(
    `INSERT INTO audit_events (id, actor_type, actor_id, tenant_id, action, outcome, meta)
     VALUES ($1, 'platform', $2, $3, $4, $5, $6::jsonb)`,
    [
      newId(),
      input.actorId,
      input.tenantId ?? null,
      input.action,
      input.outcome,
      JSON.stringify(input.meta ?? {}),
    ],
  );
}

function mapEndpoint(row: Record<string, unknown>): PlatformWebhookEndpoint {
  return {
    id: String(row.id),
    code: String(row.code),
    label: String(row.label),
    targetUrl: String(row.target_url),
    eventTypes: Array.isArray(row.event_types) ? (row.event_types as string[]) : [],
    tenantId: row.tenant_id ? String(row.tenant_id) : null,
    status: String(row.status) as 'enabled' | 'disabled',
    signingSecretConfigured: Boolean(row.signing_secret_sealed),
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    updatedAt: new Date(row.updated_at as string | Date).toISOString(),
  };
}

function mapDelivery(row: Record<string, unknown>): PlatformWebhookDelivery {
  return {
    id: String(row.id),
    endpointId: String(row.endpoint_id),
    eventType: String(row.event_type),
    deliveryStatus: String(row.delivery_status) as PlatformWebhookDelivery['deliveryStatus'],
    httpStatus: row.http_status == null ? null : Number(row.http_status),
    attempt: Number(row.attempt ?? 1),
    errorCode: String(row.error_code ?? ''),
    payloadMeta: (row.payload_meta as Record<string, unknown>) ?? {},
    createdAt: new Date(row.created_at as string | Date).toISOString(),
  };
}

function parseEventTypes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    const t = String(item).trim();
    if (!t) continue;
    if (!PLATFORM_WEBHOOK_EVENT_TYPES.includes(t as PlatformWebhookEventType)) {
      throw new TenantAccessError('WEBHOOK_EVENT_INVALID', `Unknown event type: ${t}`);
    }
    if (!out.includes(t)) out.push(t);
  }
  if (out.length === 0) throw new TenantAccessError('WEBHOOK_EVENT_INVALID', 'At least one event type required');
  return out;
}

function ipv4Parts(host: string): number[] | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return null;
  const parts = match.slice(1).map((part) => Number(part));
  if (parts.some((n) => n > 255)) return null;
  return parts;
}

/** Loopback, private, link-local, and cloud-metadata addresses. Never a webhook target. */
function isBlockedAddress(host: string): boolean {
  const name = host.replace(/\.$/, '').toLowerCase();
  if (
    name === 'metadata' ||
    name === 'metadata.google.internal' ||
    name.endsWith('.metadata.google.internal') ||
    name === 'instance-data' ||
    name.endsWith('.internal')
  ) {
    return true;
  }
  const v4 = ipv4Parts(name);
  if (v4) {
    const a = v4[0] ?? 0;
    const b = v4[1] ?? 0;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (name.includes(':')) {
    return name === '::1' || name === '::' || name.startsWith('fe80:') || name.startsWith('fc') || name.startsWith('fd');
  }
  return false;
}

function isLabWebhookHost(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost');
}

function liveWebhookTargetsAllowed(): boolean {
  return process.env.NODE_ENV === 'production' && process.env.ALLOW_LIVE_WEBHOOK_TARGETS === '1';
}

function assertLabTargetUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new TenantAccessError('WEBHOOK_URL_INVALID', 'Invalid target URL');
  }
  if (parsed.username || parsed.password) {
    throw new TenantAccessError('WEBHOOK_URL_INVALID', 'URL must not include credentials');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new TenantAccessError('WEBHOOK_URL_INVALID', 'URL must be http or https');
  }
  const host = parsed.hostname.replace(/\.$/, '').toLowerCase();
  if (host !== '127.0.0.1' && host !== 'localhost' && isBlockedAddress(host)) {
    throw new TenantAccessError('WEBHOOK_TARGET_BLOCKED', 'That host is not an allowed webhook target');
  }
  if (isLabWebhookHost(host)) {
    if (liveWebhookTargetsAllowed()) {
      throw new TenantAccessError(
        'WEBHOOK_TARGET_BLOCKED',
        'Live webhook mode cannot target the local machine',
      );
    }
    return;
  }
  if (!liveWebhookTargetsAllowed()) {
    throw new TenantAccessError(
      'WEBHOOK_TARGET_BLOCKED',
      'Target A allows lab hosts only (.localhost / 127.0.0.1)',
    );
  }
  if (parsed.protocol !== 'https:') {
    throw new TenantAccessError('WEBHOOK_URL_INVALID', 'Live webhook targets must use https');
  }
}

async function assertResolvedWebhookTarget(url: string): Promise<void> {
  assertLabTargetUrl(url);
  const host = new URL(url).hostname.replace(/\.$/, '').toLowerCase();
  if (isLabWebhookHost(host)) return;
  let records: Array<{ address: string }>;
  try {
    records = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new TenantAccessError('WEBHOOK_TARGET_BLOCKED', 'Webhook host could not be resolved');
  }
  if (records.length === 0 || records.some((record) => isBlockedAddress(record.address))) {
    throw new TenantAccessError('WEBHOOK_TARGET_BLOCKED', 'Webhook host resolved to a blocked address');
  }
}

export async function listPlatformWebhookEndpoints(pool: Pool): Promise<PlatformWebhookEndpoint[]> {
  const result = await pool.query(
    `SELECT id, code, label, target_url, event_types, tenant_id, status, signing_secret_sealed, created_at, updated_at
     FROM platform_webhook_endpoints
     ORDER BY code ASC`,
  );
  return result.rows.map((r) => mapEndpoint(r as Record<string, unknown>));
}

export async function upsertPlatformWebhookEndpoint(
  pool: Pool,
  input: {
    actorId: string;
    code: string;
    label: string;
    targetUrl: string;
    eventTypes: unknown;
    tenantId?: string | null;
    status?: 'enabled' | 'disabled';
    signingSecret?: string | null;
  },
): Promise<PlatformWebhookEndpoint> {
  const code = String(input.code).trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{2,63}$/.test(code)) {
    throw new TenantAccessError('WEBHOOK_CODE_INVALID', 'code must match [a-z][a-z0-9_]{2,63}');
  }
  const label = String(input.label).trim();
  const targetUrl = String(input.targetUrl).trim();
  assertLabTargetUrl(targetUrl);
  const eventTypes = parseEventTypes(input.eventTypes);
  const status = input.status === 'enabled' ? 'enabled' : 'disabled';

  let tenantId: string | null = input.tenantId ?? null;
  if (tenantId) {
    const t = await pool.query(`SELECT id FROM tenants WHERE id = $1`, [tenantId]);
    if (t.rowCount === 0) throw new TenantAccessError('TENANT_UNKNOWN', 'unknown tenant');
  }

  const replaceSecret = input.signingSecret !== undefined;
  let signingSecretSealed: string | null = null;
  if (replaceSecret && input.signingSecret !== null) {
    const secret = String(input.signingSecret).trim();
    if (secret.length > 0) {
      signingSecretSealed = sealSecret(secret, encryptionKey());
    }
  }

  const id = newId();
  await pool.query(
    `INSERT INTO platform_webhook_endpoints (
      id, code, label, target_url, event_types, tenant_id, status,
      signing_secret_sealed, updated_by_platform_account_id
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
    ON CONFLICT (code) DO UPDATE SET
      label = EXCLUDED.label,
      target_url = EXCLUDED.target_url,
      event_types = EXCLUDED.event_types,
      tenant_id = EXCLUDED.tenant_id,
      status = EXCLUDED.status,
      signing_secret_sealed = CASE
        WHEN $10 THEN EXCLUDED.signing_secret_sealed
        ELSE platform_webhook_endpoints.signing_secret_sealed
      END,
      updated_by_platform_account_id = EXCLUDED.updated_by_platform_account_id,
      updated_at = now()`,
    [
      id,
      code,
      label,
      targetUrl,
      eventTypes,
      tenantId,
      status,
      signingSecretSealed,
      input.actorId,
      replaceSecret,
    ],
  );

  await writeAudit(pool, {
    actorId: input.actorId,
    tenantId,
    action: 'platform_webhook_endpoint_upsert',
    outcome: 'success',
    meta: { code, status, events: eventTypes.length },
  });

  const row = await pool.query(`SELECT * FROM platform_webhook_endpoints WHERE code = $1`, [code]);
  return mapEndpoint(row.rows[0] as Record<string, unknown>);
}

export async function listPlatformWebhookDeliveries(
  pool: Pool,
  opts: { endpointId?: string; limit?: number } = {},
): Promise<PlatformWebhookDelivery[]> {
  const limit = boundedInt(opts.limit, 100, 1, 200);
  const params: unknown[] = [];
  let where = '';
  if (opts.endpointId) {
    params.push(opts.endpointId);
    where = `WHERE endpoint_id = $1`;
  }
  params.push(limit);
  const result = await pool.query(
    `SELECT * FROM platform_webhook_deliveries
     ${where}
     ORDER BY created_at DESC
     LIMIT $${params.length}`,
    params,
  );
  return result.rows.map((r) => mapDelivery(r as Record<string, unknown>));
}

async function recordDelivery(
  pool: Pool,
  input: {
    endpointId: string;
    eventType: string;
    deliveryStatus: PlatformWebhookDelivery['deliveryStatus'];
    httpStatus?: number | null;
    errorCode?: string;
    payloadMeta?: Record<string, unknown>;
  },
): Promise<PlatformWebhookDelivery> {
  const id = newId();
  await pool.query(
    `INSERT INTO platform_webhook_deliveries (
      id, endpoint_id, event_type, delivery_status, http_status, error_code, payload_meta
    ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
    [
      id,
      input.endpointId,
      input.eventType,
      input.deliveryStatus,
      input.httpStatus ?? null,
      String(input.errorCode ?? ''),
      JSON.stringify(input.payloadMeta ?? {}),
    ],
  );
  const row = await pool.query(`SELECT * FROM platform_webhook_deliveries WHERE id = $1`, [id]);
  return mapDelivery(row.rows[0] as Record<string, unknown>);
}

/** Lab/test delivery — HTTP POST to registered URL (Target A hosts only). */
export async function testPlatformWebhookEndpoint(
  pool: Pool,
  input: { actorId: string; endpointId: string; eventType?: string },
): Promise<PlatformWebhookDelivery> {
  const row = await pool.query(`SELECT * FROM platform_webhook_endpoints WHERE id = $1`, [input.endpointId]);
  if (row.rowCount === 0) throw new TenantAccessError('WEBHOOK_NOT_FOUND', 'endpoint not found');
  const ep = mapEndpoint(row.rows[0] as Record<string, unknown>);
  const eventType = String(input.eventType ?? 'platform.ping').trim();
  if (!ep.eventTypes.includes(eventType) && eventType !== 'platform.ping') {
    throw new TenantAccessError('WEBHOOK_EVENT_NOT_SUBSCRIBED', 'endpoint not subscribed to event');
  }
  if (ep.status !== 'enabled') {
    return recordDelivery(pool, {
      endpointId: ep.id,
      eventType,
      deliveryStatus: 'skipped_lab',
      errorCode: 'ENDPOINT_DISABLED',
      payloadMeta: { code: ep.code, reason: 'disabled' },
    });
  }

  await assertResolvedWebhookTarget(ep.targetUrl);
  const body = JSON.stringify({
    eventType,
    sentAt: new Date().toISOString(),
    tenantId: ep.tenantId,
    meta: { test: true, endpointCode: ep.code },
  });

  try {
    const res = await fetch(ep.targetUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-myskolos-webhook-event': eventType },
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(8_000),
    });
    if (res.status >= 300 && res.status < 400) {
      const blocked = await recordDelivery(pool, {
        endpointId: ep.id,
        eventType,
        deliveryStatus: 'failed',
        httpStatus: res.status,
        errorCode: 'REDIRECT_BLOCKED',
        payloadMeta: { code: ep.code },
      });
      await writeAudit(pool, {
        actorId: input.actorId,
        tenantId: ep.tenantId,
        action: 'platform_webhook_test_delivery',
        outcome: 'failed',
        meta: { endpointCode: ep.code, eventType, errorCode: 'REDIRECT_BLOCKED' },
      });
      return blocked;
    }
    const deliveryStatus = res.ok ? 'success' : 'failed';
    const delivery = await recordDelivery(pool, {
      endpointId: ep.id,
      eventType,
      deliveryStatus,
      httpStatus: res.status,
      errorCode: res.ok ? '' : 'HTTP_ERROR',
      payloadMeta: { code: ep.code, targetHost: new URL(ep.targetUrl).hostname },
    });
    await writeAudit(pool, {
      actorId: input.actorId,
      tenantId: ep.tenantId,
      action: 'platform_webhook_test_delivery',
      outcome: deliveryStatus,
      meta: { endpointCode: ep.code, eventType, httpStatus: res.status },
    });
    return delivery;
  } catch (err) {
    const delivery = await recordDelivery(pool, {
      endpointId: ep.id,
      eventType,
      deliveryStatus: 'failed',
      errorCode: 'NETWORK_ERROR',
      payloadMeta: {
        code: ep.code,
        message:
          err instanceof Error
            ? err.message.replace(/https?:\/\/\S+/gi, '[url]').slice(0, 200)
            : 'fetch failed',
      },
    });
    await writeAudit(pool, {
      actorId: input.actorId,
      tenantId: ep.tenantId,
      action: 'platform_webhook_test_delivery',
      outcome: 'failed',
      meta: { endpointCode: ep.code, eventType },
    });
    return delivery;
  }
}