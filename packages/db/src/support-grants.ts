import type { Pool, PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';

const MAX_GRANT_MS = 60 * 60 * 1000;

/** Minimum data/resource domains for OD-13 / ADR-008 scoped grants. */
export const SUPPORT_DATA_DOMAINS = [
  'tenant_operations',
  'students',
  'finance',
  'attendance',
  'results',
  'staff',
  'documents',
] as const;

export type SupportDataDomain = (typeof SUPPORT_DATA_DOMAINS)[number];

export type SupportGrantStatus = 'pending' | 'approved' | 'denied' | 'expired' | 'revoked';

export type SupportGrantRecord = {
  id: string;
  tenantId: string;
  requesterPlatformAccountId: string;
  approverPlatformAccountId: string | null;
  purpose: string;
  ticketRef: string;
  dataDomains: SupportDataDomain[];
  durationMinutes: number;
  status: SupportGrantStatus;
  startsAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  breakGlass: boolean;
  createdAt: Date;
};

type GrantScope = {
  dataDomains: SupportDataDomain[];
  durationMinutes: number;
};

function clampDurationMinutes(raw: number): number {
  return Math.min(Math.max(1, Math.trunc(raw)), 60);
}

/** Validate and normalise data-domain allowlist input (pure; unit-tested). */
export function parseSupportDataDomains(raw: unknown): SupportDataDomain[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new TenantAccessError('GRANT_SCOPE_INVALID', 'At least one data domain is required');
  }
  const allowed = new Set<string>(SUPPORT_DATA_DOMAINS);
  const out: SupportDataDomain[] = [];
  for (const item of raw) {
    const d = String(item ?? '');
    if (!allowed.has(d)) {
      throw new TenantAccessError('GRANT_SCOPE_INVALID', `Unknown data domain: ${d}`);
    }
    if (!out.includes(d as SupportDataDomain)) out.push(d as SupportDataDomain);
  }
  return out;
}

function parseDomains(raw: unknown): SupportDataDomain[] {
  return parseSupportDataDomains(raw);
}

function readScope(scopeJson: unknown): GrantScope {
  const obj = (scopeJson && typeof scopeJson === 'object' ? scopeJson : {}) as Record<
    string,
    unknown
  >;
  return {
    dataDomains: parseDomains(obj.dataDomains),
    durationMinutes: clampDurationMinutes(Number(obj.durationMinutes ?? 60)),
  };
}

function mapGrant(row: Record<string, unknown>): SupportGrantRecord {
  const scope = readScope(row.scope_json);
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    requesterPlatformAccountId: String(row.requester_platform_account_id),
    approverPlatformAccountId: row.approver_platform_account_id
      ? String(row.approver_platform_account_id)
      : null,
    purpose: String(row.purpose),
    ticketRef: String(row.ticket_ref),
    dataDomains: scope.dataDomains,
    durationMinutes: scope.durationMinutes,
    status: String(row.status) as SupportGrantStatus,
    startsAt: new Date(String(row.starts_at)),
    expiresAt: new Date(String(row.expires_at)),
    revokedAt: row.revoked_at ? new Date(String(row.revoked_at)) : null,
    breakGlass: Boolean(row.break_glass),
    createdAt: new Date(String(row.created_at)),
  };
}

async function writeAudit(
  client: Pool | PoolClient,
  input: {
    actorId: string;
    tenantId: string | null;
    action: string;
    outcome: string;
    meta: Record<string, unknown>;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO audit_events (id, actor_type, actor_id, tenant_id, action, outcome, meta)
     VALUES ($1, 'platform_account', $2, $3, $4, $5, $6::jsonb)`,
    [
      newId(),
      input.actorId,
      input.tenantId,
      input.action,
      input.outcome,
      JSON.stringify(input.meta),
    ],
  );
}

async function loadGrant(
  client: Pool | PoolClient,
  grantId: string,
): Promise<SupportGrantRecord | null> {
  const result = await client.query(`SELECT * FROM support_grants WHERE id = $1`, [grantId]);
  if (!result.rowCount) return null;
  return mapGrant(result.rows[0] as Record<string, unknown>);
}

/**
 * Request an ordinary support grant (status=pending) or emergency break-glass (status=approved).
 * Body-supplied approver IDs are never trusted — ordinary grants require a separate approve step.
 */
export async function requestSupportGrant(
  controlPool: Pool,
  input: {
    tenantId: string;
    requesterId: string;
    purpose: string;
    ticketRef: string;
    durationMinutes: number;
    dataDomains: readonly string[];
    breakGlass?: boolean;
  },
): Promise<SupportGrantRecord> {
  const purpose = String(input.purpose ?? '').trim();
  const ticketRef = String(input.ticketRef ?? '').trim();
  if (purpose.length < 3 || purpose.length > 500) {
    throw new TenantAccessError('GRANT_INVALID', 'Purpose required (3–500 chars)');
  }
  if (ticketRef.length < 1 || ticketRef.length > 200) {
    throw new TenantAccessError('GRANT_INVALID', 'Ticket/incident reference required');
  }
  if (!input.tenantId) {
    throw new TenantAccessError('GRANT_INVALID', 'tenantId required');
  }

  const domains = parseDomains(input.dataDomains);
  const durationMinutes = clampDurationMinutes(input.durationMinutes);
  const breakGlass = Boolean(input.breakGlass);
  if (breakGlass && ticketRef.length < 3) {
    throw new TenantAccessError(
      'GRANT_BREAK_GLASS_INCIDENT',
      'Break-glass requires an incident ID (ticketRef)',
    );
  }

  const startsAt = new Date();
  const expiresAt = new Date(startsAt.getTime() + durationMinutes * 60_000);
  if (expiresAt.getTime() - startsAt.getTime() > MAX_GRANT_MS) {
    throw new TenantAccessError('GRANT_DURATION', 'Grant exceeds 60 minutes');
  }

  const tenantCheck = await controlPool.query(`SELECT id FROM tenants WHERE id = $1`, [
    input.tenantId,
  ]);
  if (!tenantCheck.rowCount) {
    throw new TenantAccessError('GRANT_TENANT_UNKNOWN', 'Unknown tenant');
  }

  const id = newId();
  const status: SupportGrantStatus = breakGlass ? 'approved' : 'pending';
  const scope: GrantScope = { dataDomains: domains, durationMinutes };

  await controlPool.query(
    `INSERT INTO support_grants (
       id, tenant_id, requester_platform_account_id, approver_platform_account_id,
       purpose, ticket_ref, scope_json, status, starts_at, expires_at, break_glass
     ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11)`,
    [
      id,
      input.tenantId,
      input.requesterId,
      breakGlass ? input.requesterId : null,
      purpose,
      ticketRef,
      JSON.stringify(scope),
      status,
      startsAt.toISOString(),
      expiresAt.toISOString(),
      breakGlass,
    ],
  );

  await writeAudit(controlPool, {
    actorId: input.requesterId,
    tenantId: input.tenantId,
    action: breakGlass ? 'support_grant.break_glass_create' : 'support_grant.request',
    outcome: 'ok',
    meta: {
      grantId: id,
      status,
      dataDomains: domains,
      durationMinutes,
      breakGlass,
      ticketRef,
    },
  });

  const grant = await loadGrant(controlPool, id);
  if (!grant) throw new TenantAccessError('GRANT_INVALID', 'Grant create failed');
  return grant;
}

/** @deprecated Prefer requestSupportGrant — kept name alias for gradual call-site updates. */
export async function createSupportGrant(
  controlPool: Pool,
  input: {
    tenantId: string;
    requesterId: string;
    /** Ignored for ordinary grants — dual-control uses approveSupportGrant. */
    approverId?: string;
    purpose: string;
    ticketRef: string;
    durationMinutes: number;
    dataDomains?: readonly string[];
    breakGlass?: boolean;
  },
): Promise<{ id: string; expiresAt: Date; status: SupportGrantStatus }> {
  const grant = await requestSupportGrant(controlPool, {
    tenantId: input.tenantId,
    requesterId: input.requesterId,
    purpose: input.purpose,
    ticketRef: input.ticketRef,
    durationMinutes: input.durationMinutes,
    dataDomains: input.dataDomains ?? ['tenant_operations'],
    ...(input.breakGlass !== undefined ? { breakGlass: input.breakGlass } : {}),
  });
  return { id: grant.id, expiresAt: grant.expiresAt, status: grant.status };
}

/**
 * Independent approval of a pending ordinary grant.
 * Approver must be a different platform account than the requester.
 */
export async function approveSupportGrant(
  controlPool: Pool,
  input: { grantId: string; approverId: string },
): Promise<SupportGrantRecord> {
  const existing = await loadGrant(controlPool, input.grantId);
  if (!existing) throw new TenantAccessError('GRANT_NOT_FOUND', 'Grant not found');
  if (existing.breakGlass) {
    throw new TenantAccessError('GRANT_BREAK_GLASS', 'Break-glass grants are not approved this way');
  }
  if (existing.status !== 'pending') {
    throw new TenantAccessError('GRANT_NOT_PENDING', 'Only pending grants can be approved');
  }
  if (existing.requesterPlatformAccountId === input.approverId) {
    throw new TenantAccessError('GRANT_SELF_APPROVAL', 'Requester cannot approve ordinary grants');
  }

  const startsAt = new Date();
  const expiresAt = new Date(startsAt.getTime() + existing.durationMinutes * 60_000);

  const updated = await controlPool.query(
    `UPDATE support_grants
     SET status = 'approved',
         approver_platform_account_id = $2,
         starts_at = $3,
         expires_at = $4
     WHERE id = $1 AND status = 'pending'
     RETURNING *`,
    [input.grantId, input.approverId, startsAt.toISOString(), expiresAt.toISOString()],
  );
  if (!updated.rowCount) {
    throw new TenantAccessError('GRANT_NOT_PENDING', 'Only pending grants can be approved');
  }

  await writeAudit(controlPool, {
    actorId: input.approverId,
    tenantId: existing.tenantId,
    action: 'support_grant.approve',
    outcome: 'ok',
    meta: {
      grantId: input.grantId,
      requesterId: existing.requesterPlatformAccountId,
      dataDomains: existing.dataDomains,
      durationMinutes: existing.durationMinutes,
    },
  });

  return mapGrant(updated.rows[0] as Record<string, unknown>);
}

/** Immediate revocation — takes effect for subsequent assert/use checks. */
export async function revokeSupportGrant(
  controlPool: Pool,
  input: { grantId: string; actorId: string; reason: string },
): Promise<SupportGrantRecord> {
  const reason = String(input.reason ?? '').trim();
  if (reason.length < 3 || reason.length > 500) {
    throw new TenantAccessError('GRANT_INVALID', 'Revocation reason required (3–500 chars)');
  }
  const existing = await loadGrant(controlPool, input.grantId);
  if (!existing) throw new TenantAccessError('GRANT_NOT_FOUND', 'Grant not found');
  if (existing.status === 'revoked' || existing.revokedAt) {
    throw new TenantAccessError('GRANT_ALREADY_REVOKED', 'Grant already revoked');
  }
  if (existing.status !== 'pending' && existing.status !== 'approved') {
    throw new TenantAccessError('GRANT_NOT_REVOCABLE', 'Grant cannot be revoked in this status');
  }

  const updated = await controlPool.query(
    `UPDATE support_grants
     SET status = 'revoked', revoked_at = now()
     WHERE id = $1 AND revoked_at IS NULL AND status IN ('pending','approved')
     RETURNING *`,
    [input.grantId],
  );
  if (!updated.rowCount) {
    throw new TenantAccessError('GRANT_NOT_REVOCABLE', 'Grant cannot be revoked');
  }

  await writeAudit(controlPool, {
    actorId: input.actorId,
    tenantId: existing.tenantId,
    action: 'support_grant.revoke',
    outcome: 'ok',
    meta: {
      grantId: input.grantId,
      reason,
      priorStatus: existing.status,
      breakGlass: existing.breakGlass,
    },
  });

  return mapGrant(updated.rows[0] as Record<string, unknown>);
}

export async function listSupportGrants(
  controlPool: Pool,
  input: { tenantId?: string; status?: SupportGrantStatus; limit?: number } = {},
): Promise<SupportGrantRecord[]> {
  const limit = Math.min(Math.max(1, input.limit ?? 50), 100);
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (input.tenantId) {
    params.push(input.tenantId);
    clauses.push(`tenant_id = $${params.length}`);
  }
  if (input.status) {
    params.push(input.status);
    clauses.push(`status = $${params.length}`);
  }
  params.push(limit);
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const result = await controlPool.query(
    `SELECT * FROM support_grants ${where} ORDER BY created_at DESC LIMIT $${params.length}`,
    params,
  );
  const grants: SupportGrantRecord[] = [];
  for (const row of result.rows) {
    try {
      grants.push(mapGrant(row as Record<string, unknown>));
    } catch {
      // Corrupt legacy scope_json must not 500 the platform integrations list.
      continue;
    }
  }
  return grants;
}

/**
 * Assert the platform operator holds an active approved grant for the tenant
 * (and optional required data domain). Records a use audit event on success.
 */
export async function assertActiveSupportGrant(
  controlPool: Pool,
  input: {
    tenantId: string;
    platformAccountId: string;
    requiredDomain?: SupportDataDomain | string;
    recordUse?: boolean;
  },
): Promise<SupportGrantRecord> {
  const result = await controlPool.query(
    `SELECT * FROM support_grants
     WHERE tenant_id = $1
       AND requester_platform_account_id = $2
       AND status = 'approved'
       AND revoked_at IS NULL
       AND starts_at <= now()
       AND expires_at > now()
     ORDER BY expires_at DESC
     LIMIT 20`,
    [input.tenantId, input.platformAccountId],
  );

  let matched: SupportGrantRecord | null = null;
  for (const row of result.rows) {
    const grant = mapGrant(row as Record<string, unknown>);
    if (input.requiredDomain && !grant.dataDomains.includes(input.requiredDomain as SupportDataDomain)) {
      continue;
    }
    matched = grant;
    break;
  }

  if (!matched) {
    await writeAudit(controlPool, {
      actorId: input.platformAccountId,
      tenantId: input.tenantId,
      action: 'support_grant.assert',
      outcome: 'denied',
      meta: {
        requiredDomain: input.requiredDomain ?? null,
        reason: 'no_active_grant',
      },
    });
    throw new TenantAccessError('SUPPORT_DENIED', 'No active support grant');
  }

  if (input.recordUse !== false) {
    await writeAudit(controlPool, {
      actorId: input.platformAccountId,
      tenantId: input.tenantId,
      action: 'support_grant.use',
      outcome: 'ok',
      meta: {
        grantId: matched.id,
        requiredDomain: input.requiredDomain ?? null,
        dataDomains: matched.dataDomains,
        breakGlass: matched.breakGlass,
      },
    });
  }

  return matched;
}

/**
 * Add calendar days skipping Saturday/Sunday (simple “business day” for OD-13 review SLA).
 * Plain meaning: count weekdays only for the one-business-day retrospective clock.
 */
export function addBusinessDays(from: Date, businessDays: number): Date {
  const out = new Date(from.getTime());
  let remaining = Math.trunc(businessDays);
  const step = remaining >= 0 ? 1 : -1;
  remaining = Math.abs(remaining);
  while (remaining > 0) {
    out.setUTCDate(out.getUTCDate() + step);
    const dow = out.getUTCDay();
    if (dow !== 0 && dow !== 6) remaining -= 1;
  }
  return out;
}

/**
 * Break-glass grants whose create time is at least one business day ago and that lack an
 * independent retrospective review audit (`support_grant.break_glass_retrospective_reviewed`).
 */
export async function listBreakGlassPendingRetrospectiveReview(
  controlPool: Pool,
  input: { now?: Date; limit?: number } = {},
): Promise<SupportGrantRecord[]> {
  const now = input.now ?? new Date();
  const limit = Math.min(Math.max(1, input.limit ?? 50), 100);
  const result = await controlPool.query(
    `SELECT g.*
     FROM support_grants g
     WHERE g.break_glass = true
       AND NOT EXISTS (
         SELECT 1
         FROM audit_events a
         WHERE a.action = 'support_grant.break_glass_retrospective_reviewed'
           AND a.meta->>'grantId' = g.id::text
           AND a.outcome = 'ok'
       )
     ORDER BY g.created_at ASC
     LIMIT $1`,
    [limit],
  );
  return result.rows
    .map((row) => mapGrant(row as Record<string, unknown>))
    .filter((grant) => addBusinessDays(grant.createdAt, 1).getTime() <= now.getTime());
}

/**
 * Record independent retrospective review of a break-glass grant (OD-13).
 * Reviewer must not be the original requester.
 */
export async function recordBreakGlassRetrospectiveReview(
  controlPool: Pool,
  input: {
    grantId: string;
    reviewerId: string;
    notes: string;
  },
): Promise<SupportGrantRecord> {
  const notes = String(input.notes ?? '').trim();
  if (notes.length < 3 || notes.length > 2000) {
    throw new TenantAccessError('GRANT_INVALID', 'Retrospective notes required (3–2000 chars)');
  }
  const grant = await loadGrant(controlPool, input.grantId);
  if (!grant) {
    throw new TenantAccessError('GRANT_NOT_FOUND', 'Unknown grant');
  }
  if (!grant.breakGlass) {
    throw new TenantAccessError('GRANT_INVALID', 'Retrospective review applies only to break-glass');
  }
  if (grant.requesterPlatformAccountId === input.reviewerId) {
    throw new TenantAccessError(
      'GRANT_SELF_REVIEW',
      'Break-glass retrospective review must be independent of the requester',
    );
  }

  const prior = await controlPool.query(
    `SELECT 1 FROM audit_events
     WHERE action = 'support_grant.break_glass_retrospective_reviewed'
       AND meta->>'grantId' = $1
       AND outcome = 'ok'
     LIMIT 1`,
    [input.grantId],
  );
  if (prior.rowCount) {
    throw new TenantAccessError('GRANT_ALREADY_REVIEWED', 'Retrospective review already recorded');
  }

  await writeAudit(controlPool, {
    actorId: input.reviewerId,
    tenantId: grant.tenantId,
    action: 'support_grant.break_glass_retrospective_reviewed',
    outcome: 'ok',
    meta: {
      grantId: grant.id,
      ticketRef: grant.ticketRef,
      requesterId: grant.requesterPlatformAccountId,
      notes,
    },
  });

  return grant;
}
