import type { Pool } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';

export type PlatformFeatureFlag = {
  id: string;
  code: string;
  label: string;
  description: string;
  defaultEnabled: boolean;
  rolloutStatus: 'off' | 'lab' | 'on';
  createdAt: string;
  updatedAt: string;
};

export type TenantFeatureFlagOverride = {
  id: string;
  tenantId: string;
  flagId: string;
  flagCode: string;
  enabled: boolean;
  notes: string;
  updatedAt: string;
};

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

function mapFlag(row: Record<string, unknown>): PlatformFeatureFlag {
  return {
    id: String(row.id),
    code: String(row.code),
    label: String(row.label),
    description: String(row.description ?? ''),
    defaultEnabled: Boolean(row.default_enabled),
    rolloutStatus: String(row.rollout_status) as PlatformFeatureFlag['rolloutStatus'],
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    updatedAt: new Date(row.updated_at as string | Date).toISOString(),
  };
}

function effectiveFromFlag(flag: PlatformFeatureFlag, override: boolean | null): boolean {
  if (override !== null) return override;
  if (flag.rolloutStatus === 'off') return false;
  if (flag.rolloutStatus === 'lab') return false;
  return flag.defaultEnabled;
}

export async function listPlatformFeatureFlags(pool: Pool): Promise<PlatformFeatureFlag[]> {
  const result = await pool.query(
    `SELECT id, code, label, description, default_enabled, rollout_status, created_at, updated_at
     FROM platform_feature_flags
     ORDER BY code ASC`,
  );
  return result.rows.map((r) => mapFlag(r as Record<string, unknown>));
}

export async function upsertPlatformFeatureFlag(
  pool: Pool,
  input: {
    actorId: string;
    code: string;
    label: string;
    description?: string;
    defaultEnabled?: boolean;
    rolloutStatus?: PlatformFeatureFlag['rolloutStatus'];
  },
): Promise<PlatformFeatureFlag> {
  const code = String(input.code).trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{2,63}$/.test(code)) {
    throw new TenantAccessError('FLAG_CODE_INVALID', 'Flag code must match [a-z][a-z0-9_]{2,63}');
  }
  const label = String(input.label).trim();
  if (label.length < 2) throw new TenantAccessError('FLAG_INVALID', 'label required');
  const rollout = input.rolloutStatus ?? 'lab';
  if (!['off', 'lab', 'on'].includes(rollout)) {
    throw new TenantAccessError('FLAG_INVALID', 'invalid rollout status');
  }
  const id = newId();
  await pool.query(
    `INSERT INTO platform_feature_flags (id, code, label, description, default_enabled, rollout_status)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (code) DO UPDATE SET
       label = EXCLUDED.label,
       description = EXCLUDED.description,
       default_enabled = EXCLUDED.default_enabled,
       rollout_status = EXCLUDED.rollout_status,
       updated_at = now()`,
    [
      id,
      code,
      label,
      String(input.description ?? ''),
      input.defaultEnabled === true,
      rollout,
    ],
  );
  await writeAudit(pool, {
    actorId: input.actorId,
    action: 'platform.feature_flag.upsert',
    outcome: 'ok',
    meta: { code, rollout },
  });
  const row = await pool.query(`SELECT * FROM platform_feature_flags WHERE code = $1`, [code]);
  return mapFlag(row.rows[0] as Record<string, unknown>);
}

export async function listTenantFeatureFlagOverrides(
  pool: Pool,
  opts: { tenantId?: string; flagCode?: string } = {},
): Promise<TenantFeatureFlagOverride[]> {
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (opts.tenantId) {
    params.push(opts.tenantId);
    clauses.push(`o.tenant_id = $${params.length}`);
  }
  if (opts.flagCode) {
    params.push(opts.flagCode.trim().toLowerCase());
    clauses.push(`f.code = $${params.length}`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const result = await pool.query(
    `SELECT o.id, o.tenant_id, o.flag_id, f.code AS flag_code, o.enabled, o.notes, o.updated_at
     FROM tenant_feature_flag_overrides o
     JOIN platform_feature_flags f ON f.id = o.flag_id
     ${where}
     ORDER BY f.code ASC, o.updated_at DESC
     LIMIT 200`,
    params,
  );
  return result.rows.map((r) => ({
    id: String(r.id),
    tenantId: String(r.tenant_id),
    flagId: String(r.flag_id),
    flagCode: String(r.flag_code),
    enabled: Boolean(r.enabled),
    notes: String(r.notes ?? ''),
    updatedAt: new Date(r.updated_at as string | Date).toISOString(),
  }));
}

export async function setTenantFeatureFlagOverride(
  pool: Pool,
  input: {
    actorId: string;
    tenantId: string;
    flagCode: string;
    enabled: boolean;
    notes?: string;
  },
): Promise<TenantFeatureFlagOverride> {
  const code = input.flagCode.trim().toLowerCase();
  const flag = await pool.query(`SELECT id FROM platform_feature_flags WHERE code = $1`, [code]);
  if (!flag.rowCount) throw new TenantAccessError('FLAG_NOT_FOUND', 'Unknown flag');
  const flagId = String(flag.rows[0]!.id);
  const tenant = await pool.query(`SELECT id FROM tenants WHERE id = $1`, [input.tenantId]);
  if (!tenant.rowCount) throw new TenantAccessError('TENANT_NOT_FOUND', 'Unknown tenant');
  const id = newId();
  await pool.query(
    `INSERT INTO tenant_feature_flag_overrides
       (id, tenant_id, flag_id, enabled, notes, updated_by_platform_account_id, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,now())
     ON CONFLICT (tenant_id, flag_id) DO UPDATE SET
       enabled = EXCLUDED.enabled,
       notes = EXCLUDED.notes,
       updated_by_platform_account_id = EXCLUDED.updated_by_platform_account_id,
       updated_at = now()`,
    [id, input.tenantId, flagId, input.enabled, String(input.notes ?? ''), input.actorId],
  );
  await writeAudit(pool, {
    actorId: input.actorId,
    tenantId: input.tenantId,
    action: 'platform.feature_flag.tenant_override',
    outcome: 'ok',
    meta: { code, enabled: input.enabled },
  });
  const rows = await listTenantFeatureFlagOverrides(pool, {
    tenantId: input.tenantId,
    flagCode: code,
  });
  const hit = rows[0];
  if (!hit) throw new TenantAccessError('FLAG_OVERRIDE_FAILED', 'override not readable');
  return hit;
}

export async function clearTenantFeatureFlagOverride(
  pool: Pool,
  input: { actorId: string; tenantId: string; flagCode: string },
): Promise<void> {
  const code = input.flagCode.trim().toLowerCase();
  const flag = await pool.query(`SELECT id FROM platform_feature_flags WHERE code = $1`, [code]);
  if (!flag.rowCount) throw new TenantAccessError('FLAG_NOT_FOUND', 'Unknown flag');
  await pool.query(
    `DELETE FROM tenant_feature_flag_overrides WHERE tenant_id = $1 AND flag_id = $2`,
    [input.tenantId, flag.rows[0]!.id],
  );
  await writeAudit(pool, {
    actorId: input.actorId,
    tenantId: input.tenantId,
    action: 'platform.feature_flag.tenant_override_clear',
    outcome: 'ok',
    meta: { code },
  });
}

/**
 * Resolve whether a flag is enabled. Fail closed when the flag row is missing.
 */
export async function resolvePlatformFeatureFlag(
  pool: Pool,
  input: { code: string; tenantId?: string | null },
): Promise<boolean> {
  const code = input.code.trim().toLowerCase();
  const flagRes = await pool.query(
    `SELECT id, default_enabled, rollout_status FROM platform_feature_flags WHERE code = $1`,
    [code],
  );
  if (!flagRes.rowCount) return false;
  const flagRow = flagRes.rows[0]!;
  const flag: PlatformFeatureFlag = {
    id: String(flagRow.id),
    code,
    label: '',
    description: '',
    defaultEnabled: Boolean(flagRow.default_enabled),
    rolloutStatus: String(flagRow.rollout_status) as PlatformFeatureFlag['rolloutStatus'],
    createdAt: '',
    updatedAt: '',
  };
  let override: boolean | null = null;
  if (input.tenantId) {
    const ovr = await pool.query(
      `SELECT enabled FROM tenant_feature_flag_overrides
       WHERE tenant_id = $1 AND flag_id = $2`,
      [input.tenantId, flag.id],
    );
    if (ovr.rowCount) override = Boolean(ovr.rows[0]!.enabled);
  }
  return effectiveFromFlag(flag, override);
}

export async function assertPlatformFeatureFlag(
  pool: Pool,
  input: { code: string; tenantId?: string | null },
): Promise<void> {
  const on = await resolvePlatformFeatureFlag(pool, input);
  if (!on) {
    throw new TenantAccessError('FEATURE_FLAG_DISABLED', `Feature flag disabled: ${input.code}`);
  }
}