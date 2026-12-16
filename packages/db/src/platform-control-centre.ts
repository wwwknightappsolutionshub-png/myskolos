/**
 * Platform Owner Control Centre persistence and queries (control plane only).
 * No school pupil content. Destructive restore/delete/payment stay application-restricted.
 */
import type { Pool } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { looksLikeCredential } from './sensitive-text.js';

async function writeAudit(
  pool: Pool,
  input: {
    actorId: string | null;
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

function mapRowDates<T extends Record<string, unknown>>(row: T, keys: string[]): T {
  const out: Record<string, unknown> = { ...row };
  for (const k of keys) {
    const v = out[k];
    if (v instanceof Date) out[k] = v.toISOString();
  }
  return out as T;
}

/* —— Platform accounts directory —— */

export type PlatformAccountDirectoryRow = {
  id: string;
  email: string;
  status: string;
  mfaEnabled: boolean;
  createdAt: string;
  activeSessionCount: number;
  /** All control-plane administrators are platform owners in Target A. */
  roleLabel: 'Platform owner (Super admin)';
};

export async function listPlatformAccountsDirectory(
  pool: Pool,
  input: { limit?: number } = {},
): Promise<PlatformAccountDirectoryRow[]> {
  const limit = Math.min(Math.max(1, input.limit ?? 100), 200);
  const result = await pool.query(
    `SELECT a.id, a.email_normalized, a.status, a.mfa_enabled, a.created_at,
            (SELECT count(*)::int FROM platform_sessions s
              WHERE s.account_id = a.id AND s.revoked_at IS NULL AND s.expires_at > now()) AS active_sessions
     FROM platform_accounts a
     ORDER BY a.created_at ASC
     LIMIT $1`,
    [limit],
  );
  return result.rows.map((row) => ({
    id: String(row.id),
    email: String(row.email_normalized),
    status: String(row.status),
    mfaEnabled: Boolean(row.mfa_enabled),
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    activeSessionCount: Number(row.active_sessions ?? 0),
    roleLabel: 'Platform owner (Super admin)' as const,
  }));
}

export async function setPlatformAccountStatus(
  pool: Pool,
  input: { actorId: string; accountId: string; status: 'active' | 'suspended' },
): Promise<PlatformAccountDirectoryRow> {
  if (input.actorId === input.accountId && input.status === 'suspended') {
    throw new TenantAccessError('ACCOUNT_SELF_SUSPEND', 'Cannot suspend your own platform account');
  }
  const updated = await pool.query(
    `UPDATE platform_accounts SET status = $2 WHERE id = $1
     RETURNING id, email_normalized, status, mfa_enabled, created_at`,
    [input.accountId, input.status],
  );
  if (!updated.rowCount) throw new TenantAccessError('ACCOUNT_NOT_FOUND', 'Unknown platform account');
  if (input.status === 'suspended') {
    await pool.query(
      `UPDATE platform_sessions SET revoked_at = now()
       WHERE account_id = $1 AND revoked_at IS NULL`,
      [input.accountId],
    );
  }
  await writeAudit(pool, {
    actorId: input.actorId,
    action: 'platform.account.status',
    outcome: 'ok',
    meta: { accountId: input.accountId, status: input.status },
  });
  const row = updated.rows[0]!;
  return {
    id: String(row.id),
    email: String(row.email_normalized),
    status: String(row.status),
    mfaEnabled: Boolean(row.mfa_enabled),
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    activeSessionCount: 0,
    roleLabel: 'Platform owner (Super admin)' as const,
  };
}

/* —— Audit / analytics —— */

export type AuditEventRow = {
  id: string;
  actorType: string;
  actorId: string | null;
  tenantId: string | null;
  action: string;
  outcome: string;
  meta: Record<string, unknown>;
  createdAt: string;
};

export async function listPlatformAuditEvents(
  pool: Pool,
  input: {
    limit?: number | undefined;
    actionPrefix?: string | undefined;
    tenantId?: string | undefined;
  } = {},
): Promise<AuditEventRow[]> {
  const limit = Math.min(Math.max(1, input.limit ?? 50), 200);
  const params: unknown[] = [];
  const where: string[] = [];
  if (input.actionPrefix) {
    params.push(`${input.actionPrefix}%`);
    where.push(`action LIKE $${params.length}`);
  }
  if (input.tenantId) {
    params.push(input.tenantId);
    where.push(`tenant_id = $${params.length}`);
  }
  params.push(limit);
  const sql = `SELECT id, actor_type, actor_id, tenant_id, action, outcome, meta, created_at
    FROM audit_events
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY created_at DESC
    LIMIT $${params.length}`;
  const result = await pool.query(sql, params);
  return result.rows.map((row) => ({
    id: String(row.id),
    actorType: String(row.actor_type),
    actorId: row.actor_id ? String(row.actor_id) : null,
    tenantId: row.tenant_id ? String(row.tenant_id) : null,
    action: String(row.action),
    outcome: String(row.outcome),
    meta: (row.meta ?? {}) as Record<string, unknown>,
    createdAt: new Date(row.created_at as string | Date).toISOString(),
  }));
}

export async function getPlatformAnalyticsSummary(pool: Pool): Promise<{
  tenants: { registered: number; active: number; pending: number; other: number };
  grants: { pending: number; approved: number; breakGlass: number };
  platformAccounts: { total: number; mfaEnabled: number; suspended: number };
  auditLast24h: number;
  workerReceipts: number;
  loginTrends7d: Array<{ day: string; sessions: number }>;
}> {
  const [tenants, grants, accounts, audit, workers, logins] = await Promise.all([
    pool.query(`SELECT lifecycle_state, count(*)::int AS c FROM tenants GROUP BY lifecycle_state`),
    pool.query(
      `SELECT status, break_glass, count(*)::int AS c FROM support_grants GROUP BY status, break_glass`,
    ),
    pool.query(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE mfa_enabled)::int AS mfa,
              count(*) FILTER (WHERE status = 'suspended')::int AS suspended
       FROM platform_accounts`,
    ),
    pool.query(
      `SELECT count(*)::int AS c FROM audit_events WHERE created_at > now() - interval '24 hours'`,
    ),
    pool.query(`SELECT count(*)::int AS c FROM worker_job_receipts`),
    pool.query(
      `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS c
       FROM platform_sessions
       WHERE created_at > now() - interval '7 days'
       GROUP BY 1
       ORDER BY 1`,
    ),
  ]);

  let registered = 0;
  let active = 0;
  let pending = 0;
  let other = 0;
  const pendingStates = new Set([
    'REQUESTED',
    'VALIDATED',
    'DB_CREATED',
    'ROLE_CREATED',
    'MIGRATIONS_APPLIED',
    'BASE_DATA_SEEDED',
    'HEALTH_CHECKED',
    'DOMAIN_READY',
  ]);
  for (const row of tenants.rows) {
    const c = Number(row.c);
    registered += c;
    const state = String(row.lifecycle_state).toUpperCase();
    if (state === 'ACTIVE') active += c;
    else if (pendingStates.has(state)) pending += c;
    else other += c;
  }

  let gPending = 0;
  let gApproved = 0;
  let gBg = 0;
  for (const row of grants.rows) {
    const c = Number(row.c);
    if (row.status === 'pending') gPending += c;
    if (row.status === 'approved') gApproved += c;
    if (row.break_glass) gBg += c;
  }

  const a = accounts.rows[0] ?? { total: 0, mfa: 0, suspended: 0 };
  return {
    tenants: { registered, active, pending, other },
    grants: { pending: gPending, approved: gApproved, breakGlass: gBg },
    platformAccounts: {
      total: Number(a.total ?? 0),
      mfaEnabled: Number(a.mfa ?? 0),
      suspended: Number(a.suspended ?? 0),
    },
    auditLast24h: Number(audit.rows[0]?.c ?? 0),
    workerReceipts: Number(workers.rows[0]?.c ?? 0),
    loginTrends7d: logins.rows.map((row) => ({
      day: String(row.day),
      sessions: Number(row.c),
    })),
  };
}

/* —— Tenant lifecycle (safe transitions only) —— */

const SAFE_LIFECYCLE = new Set([
  'ACTIVE->SUSPENDING',
  'SUSPENDING->SUSPENDED',
  'SUSPENDED->ACTIVE',
  'ACTIVE->ACTIVE',
]);

export async function transitionTenantLifecycle(
  pool: Pool,
  input: { actorId: string; tenantId: string; toState: string; reason: string },
): Promise<{ id: string; lifecycleState: string }> {
  const reason = String(input.reason ?? '').trim();
  if (reason.length < 3) {
    throw new TenantAccessError('LIFECYCLE_REASON', 'Reason required (min 3 chars)');
  }
  const toState = String(input.toState).toUpperCase();
  if (['DELETED', 'DELETION_PENDING', 'OFFBOARDING', 'EXPORT_READY'].includes(toState)) {
    throw new TenantAccessError(
      'LIFECYCLE_RESTRICTED',
      'Offboarding/deletion transitions require completed safeguards — use data-lifecycle workflow',
    );
  }
  const current = await pool.query(`SELECT id, lifecycle_state FROM tenants WHERE id = $1`, [
    input.tenantId,
  ]);
  if (!current.rowCount) throw new TenantAccessError('TENANT_UNKNOWN', 'Unknown tenant');
  const from = String(current.rows[0]!.lifecycle_state).toUpperCase();
  const key = `${from}->${toState}`;
  if (!SAFE_LIFECYCLE.has(key) && from !== toState) {
    throw new TenantAccessError(
      'LIFECYCLE_FORBIDDEN',
      `Transition ${from} → ${toState} is not permitted from this console`,
    );
  }
  const updated = await pool.query(
    `UPDATE tenants SET lifecycle_state = $2, updated_at = now() WHERE id = $1
     RETURNING id, lifecycle_state`,
    [input.tenantId, toState],
  );
  await writeAudit(pool, {
    actorId: input.actorId,
    tenantId: input.tenantId,
    action: 'platform.tenant.lifecycle',
    outcome: 'ok',
    meta: { from, to: toState, reason },
  });
  return {
    id: String(updated.rows[0]!.id),
    lifecycleState: String(updated.rows[0]!.lifecycle_state),
  };
}

/* —— Generic helpers for admin tables —— */

export async function listWorkerJobReceipts(
  pool: Pool,
  limit = 50,
): Promise<
  Array<{ jobId: string; tenantId: string; jobType: string; outcome: string; createdAt: string }>
> {
  const result = await pool.query(
    `SELECT job_id, tenant_id, job_type, outcome, created_at
     FROM worker_job_receipts ORDER BY created_at DESC LIMIT $1`,
    [Math.min(Math.max(1, limit), 100)],
  );
  return result.rows.map((r) => ({
    jobId: String(r.job_id),
    tenantId: String(r.tenant_id),
    jobType: String(r.job_type),
    outcome: String(r.outcome),
    createdAt: new Date(r.created_at as string | Date).toISOString(),
  }));
}

export async function listModuleCatalogue(pool: Pool) {
  const result = await pool.query(
    `SELECT id, name, pilot_posture, available, updated_at FROM platform_module_catalogue ORDER BY name`,
  );
  return result.rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    pilotPosture: String(r.pilot_posture),
    available: Boolean(r.available),
    updatedAt: new Date(r.updated_at as string | Date).toISOString(),
  }));
}

export async function listPlans(pool: Pool) {
  const result = await pool.query(
    `SELECT id, code, name, description, monthly_price_minor, annual_price_minor, currency, active,
            sms_enabled, whatsapp_enabled, tax_label, tax_rate_bps, tax_note, publication_status, created_at
     FROM platform_plans ORDER BY code`,
  );
  const mods = await pool.query(`SELECT plan_id, module_code FROM platform_plan_modules`);
  return result.rows.map((r) => ({
    id: String(r.id),
    moduleCodes: mods.rows
      .filter((m) => String(m.plan_id) === String(r.id))
      .map((m) => String(m.module_code)),
    code: String(r.code),
    name: String(r.name),
    description: String(r.description),
    monthlyPriceMinor: Number(r.monthly_price_minor),
    annualPriceMinor: Number(r.annual_price_minor ?? 0),
    currency: String(r.currency),
    active: Boolean(r.active),
    smsEnabled: Boolean(r.sms_enabled),
    whatsappEnabled: Boolean(r.whatsapp_enabled),
    taxLabel: String(r.tax_label ?? ''),
    taxRateBps: r.tax_rate_bps == null ? null : Number(r.tax_rate_bps),
    taxNote: String(r.tax_note ?? ''),
    publicationStatus: String(r.publication_status ?? 'draft'),
    createdAt: new Date(r.created_at as string | Date).toISOString(),
  }));
}

export async function upsertPlan(
  pool: Pool,
  input: {
    actorId: string;
    id?: string;
    code: string;
    name: string;
    description?: string;
    monthlyPriceMinor?: number;
    annualPriceMinor?: number;
    currency?: string;
    active?: boolean;
    smsEnabled?: boolean;
    whatsappEnabled?: boolean;
    taxLabel?: string;
    taxRateBps?: number | null;
    taxNote?: string;
    publicationStatus?: 'draft' | 'published' | 'archived';
    moduleCodes?: string[];
  },
) {
  const code = String(input.code).trim().toLowerCase();
  const name = String(input.name).trim();
  if (!/^[a-z0-9_-]{2,40}$/.test(code) || name.length < 2) {
    throw new TenantAccessError('PLAN_INVALID', 'Invalid plan code or name');
  }
  const publication = input.publicationStatus ?? 'draft';
  if (!['draft', 'published', 'archived'].includes(publication)) {
    throw new TenantAccessError('PLAN_INVALID', 'Publication must be draft, published, or archived');
  }
  const currency = String(input.currency ?? 'NGN').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new TenantAccessError('PLAN_INVALID', 'Currency must be a 3-letter code');
  const modules = input.moduleCodes?.map((code) => code.trim()).filter(Boolean);
  if (publication === 'published' && modules && modules.length === 0) {
    throw new TenantAccessError('PLAN_INVALID', 'A published plan needs at least one module');
  }
  const id = input.id ?? newId();
  await pool.query(
    `INSERT INTO platform_plans (
       id, code, name, description, monthly_price_minor, annual_price_minor, currency, active,
       sms_enabled, whatsapp_enabled, tax_label, tax_rate_bps, tax_note, publication_status
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     ON CONFLICT (code) DO UPDATE SET
       name = EXCLUDED.name,
       description = EXCLUDED.description,
       monthly_price_minor = EXCLUDED.monthly_price_minor,
       annual_price_minor = EXCLUDED.annual_price_minor,
       currency = EXCLUDED.currency,
       active = EXCLUDED.active,
       sms_enabled = EXCLUDED.sms_enabled,
       whatsapp_enabled = EXCLUDED.whatsapp_enabled,
       tax_label = EXCLUDED.tax_label,
       tax_rate_bps = EXCLUDED.tax_rate_bps,
       tax_note = EXCLUDED.tax_note,
       publication_status = EXCLUDED.publication_status,
       updated_at = now()`,
    [
      id,
      code,
      name,
      String(input.description ?? ''),
      Math.max(0, Number(input.monthlyPriceMinor ?? 0)),
      Math.max(0, Number(input.annualPriceMinor ?? 0)),
      currency,
      input.active !== false,
      Boolean(input.smsEnabled),
      Boolean(input.whatsappEnabled),
      String(input.taxLabel ?? ''),
      input.taxRateBps == null || Number.isNaN(Number(input.taxRateBps)) ? null : Math.trunc(Number(input.taxRateBps)),
      String(input.taxNote ?? ''),
      publication,
    ],
  );
  if (modules) {
    const plan = await pool.query(`SELECT id FROM platform_plans WHERE code = $1`, [code]);
    const planId = String(plan.rows[0].id);
    await pool.query(`DELETE FROM platform_plan_modules WHERE plan_id = $1`, [planId]);
    for (const moduleCode of modules) {
      await pool.query(
        `INSERT INTO platform_plan_modules (plan_id, module_code) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
        [planId, moduleCode],
      );
    }
    await pool.query(
      `INSERT INTO platform_plan_events (id, plan_id, action, summary, actor_id)
       VALUES ($1,$2,'plan.modules',$3,$4)`,
      [newId(), planId, modules.join(','), input.actorId],
    );
  }
  await writeAudit(pool, {
    actorId: input.actorId,
    action: 'platform.plan.upsert',
    outcome: 'ok',
    meta: { code, name },
  });
  const plans = await listPlans(pool);
  return plans.find((p) => p.code === code)!;
}

export async function assignTenantEntitlement(
  pool: Pool,
  input: {
    actorId: string;
    tenantId: string;
    planId: string;
    notes?: string;
    seatsLimit?: number | null;
    aiEnabled?: boolean;
    aiMonthlyTokenAllowance?: number;
    announcementEmailDailyCap?: number;
  },
) {
  await pool.query(
    `UPDATE tenant_entitlements SET status = 'cancelled', updated_at = now()
     WHERE tenant_id = $1 AND status = 'active'`,
    [input.tenantId],
  );
  const id = newId();
  await pool.query(
    `INSERT INTO tenant_entitlements
      (id, tenant_id, plan_id, status, seats_limit, notes, created_by_platform_account_id,
       ai_enabled, ai_monthly_token_allowance, announcement_email_daily_cap)
     VALUES ($1,$2,$3,'active',$4,$5,$6,$7,$8,$9)`,
    [
      id,
      input.tenantId,
      input.planId,
      input.seatsLimit ?? null,
      String(input.notes ?? ''),
      input.actorId,
      Boolean(input.aiEnabled),
      Math.max(0, Number(input.aiMonthlyTokenAllowance ?? 2_000_000)),
      Math.max(0, Number(input.announcementEmailDailyCap ?? 200)),
    ],
  );
  await writeAudit(pool, {
    actorId: input.actorId,
    tenantId: input.tenantId,
    action: 'platform.entitlement.assign',
    outcome: 'ok',
    meta: { planId: input.planId, entitlementId: id },
  });
  return { id, tenantId: input.tenantId, planId: input.planId, status: 'active' };
}

export async function listTenantEntitlements(pool: Pool) {
  const result = await pool.query(
    `SELECT e.id, e.tenant_id, e.plan_id, e.status, e.seats_limit, e.notes, e.starts_at, e.created_at,
            e.ai_enabled, e.ai_monthly_token_allowance, e.announcement_email_daily_cap,
            p.code AS plan_code, p.name AS plan_name, t.slug AS tenant_slug
     FROM tenant_entitlements e
     JOIN platform_plans p ON p.id = e.plan_id
     JOIN tenants t ON t.id = e.tenant_id
     ORDER BY e.created_at DESC
     LIMIT 100`,
  );
  return result.rows.map((r) => ({
    id: String(r.id),
    tenantId: String(r.tenant_id),
    tenantSlug: String(r.tenant_slug),
    planId: String(r.plan_id),
    planCode: String(r.plan_code),
    planName: String(r.plan_name),
    status: String(r.status),
    seatsLimit: r.seats_limit == null ? null : Number(r.seats_limit),
    aiEnabled: Boolean(r.ai_enabled),
    aiMonthlyTokenAllowance: Number(r.ai_monthly_token_allowance ?? 2_000_000),
    announcementEmailDailyCap: Number(r.announcement_email_daily_cap ?? 200),
    notes: String(r.notes),
    startsAt: new Date(r.starts_at as string | Date).toISOString(),
    createdAt: new Date(r.created_at as string | Date).toISOString(),
  }));
}

export async function getActiveEntitlementForTenant(pool: Pool, tenantId: string) {
  const result = await pool.query(
    `SELECT e.id, e.tenant_id, e.plan_id, e.status, e.seats_limit, e.notes,
            e.ai_enabled, e.ai_monthly_token_allowance, e.announcement_email_daily_cap,
            p.code AS plan_code, p.name AS plan_name
     FROM tenant_entitlements e
     JOIN platform_plans p ON p.id = e.plan_id
     WHERE e.tenant_id = $1 AND e.status = 'active'
     ORDER BY e.starts_at DESC
     LIMIT 1`,
    [tenantId],
  );
  const r = result.rows[0];
  if (!r) return null;
  return {
    id: String(r.id),
    tenantId: String(r.tenant_id),
    planId: String(r.plan_id),
    planCode: String(r.plan_code),
    planName: String(r.plan_name),
    status: String(r.status),
    seatsLimit: r.seats_limit == null ? null : Number(r.seats_limit),
    aiEnabled: Boolean(r.ai_enabled),
    aiMonthlyTokenAllowance: Number(r.ai_monthly_token_allowance ?? 2_000_000),
    announcementEmailDailyCap: Number(r.announcement_email_daily_cap ?? 200),
    notes: String(r.notes ?? ''),
  };
}

export async function createSubscriptionRecord(
  pool: Pool,
  input: {
    actorId: string;
    tenantId: string;
    planId?: string | undefined;
    periodLabel: string;
    amountMinor?: number | undefined;
    currency?: string | undefined;
    notes?: string | undefined;
  },
) {
  const periodLabel = String(input.periodLabel).trim();
  if (periodLabel.length < 2) {
    throw new TenantAccessError('SUBSCRIPTION_INVALID', 'periodLabel required');
  }
  const id = newId();
  await pool.query(
    `INSERT INTO platform_subscription_records
      (id, tenant_id, plan_id, period_label, amount_minor, currency, status, notes, created_by_platform_account_id)
     VALUES ($1,$2,$3,$4,$5,$6,'draft',$7,$8)`,
    [
      id,
      input.tenantId,
      input.planId ?? null,
      periodLabel,
      Math.max(0, Number(input.amountMinor ?? 0)),
      String(input.currency ?? 'NGN'),
      String(input.notes ?? ''),
      input.actorId,
    ],
  );
  await writeAudit(pool, {
    actorId: input.actorId,
    tenantId: input.tenantId,
    action: 'platform.subscription.create',
    outcome: 'ok',
    meta: { id, periodLabel },
  });
  return { id, status: 'draft' };
}

export async function updateSubscriptionStatus(
  pool: Pool,
  input: {
    actorId: string;
    id: string;
    status: 'draft' | 'issued' | 'paid_manual' | 'paid_paystack' | 'void' | 'overdue';
  },
) {
  // paid_manual is bookkeeping only. paid_paystack is set by verified webhook, not this helper.
  const updated = await pool.query(
    `UPDATE platform_subscription_records SET status = $2, updated_at = now()
     WHERE id = $1 RETURNING id, status, tenant_id`,
    [input.id, input.status],
  );
  if (!updated.rowCount) throw new TenantAccessError('SUBSCRIPTION_NOT_FOUND', 'Unknown record');
  await writeAudit(pool, {
    actorId: input.actorId,
    tenantId: String(updated.rows[0]!.tenant_id),
    action: 'platform.subscription.status',
    outcome: 'ok',
    meta: { id: input.id, status: input.status },
  });
  return { id: input.id, status: input.status };
}

export async function getSubscriptionRecord(pool: Pool, id: string) {
  const result = await pool.query(
    `SELECT s.*, t.slug AS tenant_slug
     FROM platform_subscription_records s
     JOIN tenants t ON t.id = s.tenant_id
     WHERE s.id = $1`,
    [id],
  );
  if (!result.rows[0]) throw new TenantAccessError('SUBSCRIPTION_NOT_FOUND', 'Unknown record');
  const r = result.rows[0] as Record<string, unknown>;
  return {
    id: String(r.id),
    tenantId: String(r.tenant_id),
    tenantSlug: String(r.tenant_slug),
    planId: r.plan_id ? String(r.plan_id) : null,
    periodLabel: String(r.period_label),
    amountMinor: Number(r.amount_minor),
    currency: String(r.currency),
    status: String(r.status),
    notes: String(r.notes),
    createdAt: new Date(r.created_at as string | Date).toISOString(),
  };
}

export async function listSubscriptionRecords(pool: Pool) {
  const result = await pool.query(
    `SELECT s.*, t.slug AS tenant_slug
     FROM platform_subscription_records s
     JOIN tenants t ON t.id = s.tenant_id
     ORDER BY s.created_at DESC LIMIT 100`,
  );
  return result.rows.map((r) => ({
    id: String(r.id),
    tenantId: String(r.tenant_id),
    tenantSlug: String(r.tenant_slug),
    planId: r.plan_id ? String(r.plan_id) : null,
    periodLabel: String(r.period_label),
    amountMinor: Number(r.amount_minor),
    currency: String(r.currency),
    status: String(r.status),
    notes: String(r.notes),
    createdAt: new Date(r.created_at as string | Date).toISOString(),
  }));
}

export async function createBackupSet(
  pool: Pool,
  input: {
    actorId: string;
    scope: string;
    tenantId?: string | null | undefined;
    label: string;
    takenAt?: string | undefined;
    bytesEstimate?: number | null | undefined;
    destinationKind?: string | undefined;
    destinationRef?: string | undefined;
    notes?: string | undefined;
  },
) {
  const label = String(input.label).trim();
  if (!String(input.actorId ?? '').trim()) throw new TenantAccessError('BACKUP_INVALID', 'Actor required');
  if (label.length < 2) throw new TenantAccessError('BACKUP_INVALID', 'label required');
  const id = newId();
  await pool.query(
    `INSERT INTO platform_backup_sets
      (id, scope, tenant_id, label, taken_at, bytes_estimate, destination_kind, destination_ref, verified, artifact_status, notes, created_by_platform_account_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,false,'metadata_only',$9,$10)`,
    [
      id,
      input.scope,
      input.tenantId ?? null,
      label,
      input.takenAt ? new Date(input.takenAt) : new Date(),
      input.bytesEstimate ?? null,
      input.destinationKind ?? 'lab_metadata',
      String(input.destinationRef ?? ''),
      String(input.notes ?? ''),
      input.actorId,
    ],
  );
  await writeAudit(pool, {
    actorId: input.actorId,
    tenantId: input.tenantId ?? null,
    action: 'platform.backup.create',
    outcome: 'ok',
    meta: { id, scope: input.scope, label, artifactStatus: 'metadata_only' },
  });
  return { id, artifactStatus: 'metadata_only' as const, verified: false, recoverable: false };
}

export async function listBackupSets(pool: Pool) {
  const result = await pool.query(
    `SELECT * FROM platform_backup_sets ORDER BY taken_at DESC LIMIT 100`,
  );
  return result.rows.map((r) => ({
    id: String(r.id),
    scope: String(r.scope),
    tenantId: r.tenant_id ? String(r.tenant_id) : null,
    label: String(r.label),
    takenAt: new Date(r.taken_at as string | Date).toISOString(),
    bytesEstimate: r.bytes_estimate == null ? null : Number(r.bytes_estimate),
    destinationKind: String(r.destination_kind),
    destinationRef: String(r.destination_ref),
    artifactStatus: String(r.artifact_status ?? 'metadata_only'),
    checksumSha256: r.checksum_sha256 ? String(r.checksum_sha256) : null,
    artifactBytes: r.artifact_bytes == null ? null : Number(r.artifact_bytes),
    recoverable: String(r.artifact_status) === 'restore_verified' && Boolean(r.verified),
    verified: String(r.artifact_status) === 'restore_verified' && Boolean(r.verified),
    notes: String(r.notes),
    createdAt: new Date(r.created_at as string | Date).toISOString(),
  }));
}

export const RESTORE_DRILL_RESULTS = ['pass', 'partial', 'fail', 'not_run'] as const;

export const RESTORE_DRILL_SCOPE_NOTE =
  'These rows are lab notes an operator recorded. RPO is how many minutes of recent data the drill treated as acceptable to lose. RTO is how many minutes the drill took before the copy was usable. A number here is not a production recovery promise and is not Contabo off-site backup proof. Restore execution stays blocked.';

function drillMetric(value: number | null | undefined, code: string): number | null {
  if (value == null || value === ('' as unknown)) return null;
  if (!Number.isFinite(value) || value < 0 || value > 100_000) {
    throw new TenantAccessError(code, 'Minutes must be a number from 0 to 100000');
  }
  return Math.trunc(value);
}

export async function recordRestoreDrill(
  pool: Pool,
  input: {
    actorId: string;
    backupSetId?: string | null;
    result: string;
    rpoMinutes?: number | null;
    rtoMinutes?: number | null;
    notes?: string;
  },
) {
  const result = String(input.result ?? '').trim();
  if (!(RESTORE_DRILL_RESULTS as readonly string[]).includes(result)) {
    throw new TenantAccessError(
      'DRILL_RESULT_INVALID',
      'Result must be pass, partial, fail, or not_run',
    );
  }
  const notes = String(input.notes ?? '').trim();
  if (notes.length > 500) {
    throw new TenantAccessError('DRILL_NOTE_INVALID', 'Notes must be 500 characters or fewer');
  }
  const rpoMinutes = drillMetric(input.rpoMinutes, 'DRILL_METRIC_INVALID');
  const rtoMinutes = drillMetric(input.rtoMinutes, 'DRILL_METRIC_INVALID');
  const backupSetId = input.backupSetId ? String(input.backupSetId) : null;
  if (backupSetId) {
    const set = await pool.query(`SELECT id FROM platform_backup_sets WHERE id = $1`, [backupSetId]);
    if (!set.rowCount) throw new TenantAccessError('BACKUP_NOT_FOUND', 'Unknown backup set');
  }
  const id = newId();
  await pool.query(
    `INSERT INTO platform_restore_drills
      (id, backup_set_id, result, rpo_minutes, rto_minutes, notes, recorded_by_platform_account_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [
      id,
      backupSetId,
      result,
      rpoMinutes,
      rtoMinutes,
      notes,
      input.actorId,
    ],
  );
  await writeAudit(pool, {
    actorId: input.actorId,
    action: 'platform.restore_drill.record',
    outcome: 'ok',
    meta: { id, result, scope: 'lab_note' },
  });
  return { id };
}

export async function listRestoreDrills(pool: Pool) {
  const result = await pool.query(
    `SELECT d.*, a.email_normalized AS actor_email
     FROM platform_restore_drills d
     LEFT JOIN platform_accounts a ON a.id = d.recorded_by_platform_account_id
     ORDER BY d.drilled_at DESC
     LIMIT 100`,
  );
  return result.rows.map((r) => ({
    id: String(r.id),
    backupSetId: r.backup_set_id ? String(r.backup_set_id) : null,
    drilledAt: new Date(r.drilled_at as string | Date).toISOString(),
    result: String(r.result),
    rpoMinutes: r.rpo_minutes == null ? null : Number(r.rpo_minutes),
    rtoMinutes: r.rto_minutes == null ? null : Number(r.rto_minutes),
    notes: String(r.notes),
    actorEmail: r.actor_email ? String(r.actor_email) : null,
  }));
}

export async function createDataLifecycleRequest(
  pool: Pool,
  input: {
    actorId: string;
    tenantId: string;
    requestType: 'export' | 'deletion' | 'offboarding';
    reason: string;
  },
) {
  const reason = String(input.reason).trim();
  if (reason.length < 5) throw new TenantAccessError('DLR_INVALID', 'Reason required');
  // Deletion/offboarding start as blocked until safeguards — still persist the request.
  const status =
    input.requestType === 'export' ? 'requested' : 'blocked_pending_safeguards';
  const id = newId();
  await pool.query(
    `INSERT INTO platform_data_lifecycle_requests
      (id, tenant_id, request_type, status, reason, requested_by_platform_account_id)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [id, input.tenantId, input.requestType, status, reason, input.actorId],
  );
  await writeAudit(pool, {
    actorId: input.actorId,
    tenantId: input.tenantId,
    action: 'platform.data_lifecycle.request',
    outcome: 'ok',
    meta: { id, requestType: input.requestType, status },
  });
  return { id, status };
}

export async function updateDataLifecycleRequest(
  pool: Pool,
  input: {
    actorId: string;
    id: string;
    status: string;
    evidenceRef?: string;
  },
) {
  const current = await pool.query(
    `SELECT * FROM platform_data_lifecycle_requests WHERE id = $1`,
    [input.id],
  );
  if (!current.rowCount) throw new TenantAccessError('DLR_NOT_FOUND', 'Unknown request');
  const row = current.rows[0]!;
  if (
    String(row.request_type) !== 'export' &&
    ['completed', 'in_progress', 'approved'].includes(input.status)
  ) {
    throw new TenantAccessError(
      'DLR_RESTRICTED',
      'Deletion/offboarding execution remains restricted until retention and recovery safeguards exist',
    );
  }
  if (input.actorId === String(row.requested_by_platform_account_id) && input.status === 'approved') {
    throw new TenantAccessError('DLR_SELF_APPROVE', 'Independent approval required');
  }
  await pool.query(
    `UPDATE platform_data_lifecycle_requests
     SET status = $2, evidence_ref = COALESCE(NULLIF($3,''), evidence_ref),
         decided_by_platform_account_id = $4, decided_at = now(), updated_at = now()
     WHERE id = $1`,
    [input.id, input.status, String(input.evidenceRef ?? ''), input.actorId],
  );
  await writeAudit(pool, {
    actorId: input.actorId,
    tenantId: String(row.tenant_id),
    action: 'platform.data_lifecycle.update',
    outcome: 'ok',
    meta: { id: input.id, status: input.status },
  });
  return { id: input.id, status: input.status };
}

export async function listDataLifecycleRequests(pool: Pool) {
  const result = await pool.query(
    `SELECT r.*, t.slug AS tenant_slug
     FROM platform_data_lifecycle_requests r
     JOIN tenants t ON t.id = r.tenant_id
     ORDER BY r.created_at DESC LIMIT 100`,
  );
  return result.rows.map((r) => ({
    id: String(r.id),
    tenantId: String(r.tenant_id),
    tenantSlug: String(r.tenant_slug),
    requestType: String(r.request_type),
    status: String(r.status),
    reason: String(r.reason),
    evidenceRef: String(r.evidence_ref),
    requestedBy: String(r.requested_by_platform_account_id),
    createdAt: new Date(r.created_at as string | Date).toISOString(),
  }));
}

export async function createPrivacyRecord(
  pool: Pool,
  input: {
    actorId: string;
    title: string;
    recordType: string;
    status?: string;
    jurisdiction?: string;
    evidenceRef?: string;
    notes?: string;
    ownerRole?: string;
  },
) {
  const title = String(input.title).trim();
  if (title.length < 3) throw new TenantAccessError('PRIVACY_INVALID', 'title required');
  const id = newId();
  await pool.query(
    `INSERT INTO platform_privacy_records
      (id, title, record_type, status, jurisdiction, evidence_ref, notes, owner_role, created_by_platform_account_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      id,
      title,
      input.recordType,
      input.status ?? 'open',
      String(input.jurisdiction ?? ''),
      String(input.evidenceRef ?? ''),
      String(input.notes ?? ''),
      String(input.ownerRole ?? 'owner'),
      input.actorId,
    ],
  );
  await writeAudit(pool, {
    actorId: input.actorId,
    action: 'platform.privacy.create',
    outcome: 'ok',
    meta: { id, recordType: input.recordType },
  });
  return { id };
}

export async function updatePrivacyRecord(
  pool: Pool,
  input: { actorId: string; id: string; status: string; notes?: string; evidenceRef?: string },
) {
  const updated = await pool.query(
    `UPDATE platform_privacy_records
     SET status = $2,
         notes = COALESCE(NULLIF($3,''), notes),
         evidence_ref = COALESCE(NULLIF($4,''), evidence_ref),
         updated_at = now()
     WHERE id = $1 RETURNING id, status`,
    [input.id, input.status, String(input.notes ?? ''), String(input.evidenceRef ?? '')],
  );
  if (!updated.rowCount) throw new TenantAccessError('PRIVACY_NOT_FOUND', 'Unknown record');
  await writeAudit(pool, {
    actorId: input.actorId,
    action: 'platform.privacy.update',
    outcome: 'ok',
    meta: { id: input.id, status: input.status },
  });
  return { id: input.id, status: input.status };
}

export async function listPrivacyRecords(pool: Pool) {
  const result = await pool.query(
    `SELECT * FROM platform_privacy_records ORDER BY updated_at DESC LIMIT 100`,
  );
  return result.rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    recordType: String(r.record_type),
    status: String(r.status),
    jurisdiction: String(r.jurisdiction),
    evidenceRef: String(r.evidence_ref),
    notes: String(r.notes),
    ownerRole: String(r.owner_role),
    updatedAt: new Date(r.updated_at as string | Date).toISOString(),
  }));
}

export async function upsertConfigEntry(
  pool: Pool,
  input: { actorId: string; key: string; valuePublic: string; description?: string },
) {
  const key = String(input.key).trim().toLowerCase();
  if (!/^[a-z][a-z0-9_.-]{1,120}$/.test(key)) {
    throw new TenantAccessError('CONFIG_INVALID', 'Invalid config key');
  }
  // Reject secret-like keys — never store credentials here.
  if (
    /(secret|password|token|api[_-]?key|private)/i.test(key) ||
    /(secret|password|token)/i.test(input.valuePublic) ||
    looksLikeCredential(input.valuePublic) ||
    looksLikeCredential(String(input.description ?? ''))
  ) {
    throw new TenantAccessError('CONFIG_SECRET_FORBIDDEN', 'Secrets must not be stored in this registry');
  }
  const prior = await pool.query(
    `SELECT value_public, description FROM platform_config_entries WHERE key = $1`,
    [key],
  );
  const previousValuePublic = prior.rowCount ? String(prior.rows[0]!.value_public) : null;
  const valuePublic = String(input.valuePublic);
  await pool.query(
    `INSERT INTO platform_config_entries (key, value_public, description, updated_by_platform_account_id, updated_at)
     VALUES ($1,$2,$3,$4,now())
     ON CONFLICT (key) DO UPDATE SET
       value_public = EXCLUDED.value_public,
       description = EXCLUDED.description,
       updated_by_platform_account_id = EXCLUDED.updated_by_platform_account_id,
       updated_at = now()`,
    [key, valuePublic, String(input.description ?? ''), input.actorId],
  );
  await writeAudit(pool, {
    actorId: input.actorId,
    action: 'platform.config.upsert',
    outcome: 'ok',
    meta: {
      key,
      previousValuePublic,
      valuePublic,
      created: !prior.rowCount,
    },
  });
  return { key };
}

export async function listConfigEntries(pool: Pool) {
  const result = await pool.query(
    `SELECT key, value_public, description, updated_by_platform_account_id, updated_at
     FROM platform_config_entries ORDER BY key`,
  );
  return result.rows.map((r) => ({
    key: String(r.key),
    valuePublic: String(r.value_public),
    description: String(r.description),
    updatedBy: r.updated_by_platform_account_id
      ? String(r.updated_by_platform_account_id)
      : null,
    updatedAt: new Date(r.updated_at as string | Date).toISOString(),
  }));
}

export async function createIncident(
  pool: Pool,
  input: {
    actorId: string;
    title: string;
    severity?: string;
    summary?: string;
    ownerLabel?: string;
  },
) {
  const title = String(input.title).trim();
  if (title.length < 3) throw new TenantAccessError('INCIDENT_INVALID', 'title required');
  const id = newId();
  await pool.query(
    `INSERT INTO platform_incidents
      (id, title, severity, status, owner_label, summary, opened_by_platform_account_id)
     VALUES ($1,$2,$3,'open',$4,$5,$6)`,
    [
      id,
      title,
      input.severity ?? 'medium',
      String(input.ownerLabel ?? ''),
      String(input.summary ?? ''),
      input.actorId,
    ],
  );
  await writeAudit(pool, {
    actorId: input.actorId,
    action: 'platform.incident.create',
    outcome: 'ok',
    meta: { id, title },
  });
  return { id };
}

export async function updateIncident(
  pool: Pool,
  input: { actorId: string; id: string; status: string; summary?: string },
) {
  const closed = input.status === 'closed' ? new Date() : null;
  const updated = await pool.query(
    `UPDATE platform_incidents
     SET status = $2,
         summary = COALESCE(NULLIF($3,''), summary),
         closed_at = COALESCE($4, closed_at),
         updated_at = now()
     WHERE id = $1 RETURNING id, status`,
    [input.id, input.status, String(input.summary ?? ''), closed],
  );
  if (!updated.rowCount) throw new TenantAccessError('INCIDENT_NOT_FOUND', 'Unknown incident');
  await writeAudit(pool, {
    actorId: input.actorId,
    action: 'platform.incident.update',
    outcome: 'ok',
    meta: { id: input.id, status: input.status },
  });
  return { id: input.id, status: input.status };
}

export async function listIncidents(pool: Pool) {
  const result = await pool.query(
    `SELECT * FROM platform_incidents ORDER BY opened_at DESC LIMIT 100`,
  );
  return result.rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    severity: String(r.severity),
    status: String(r.status),
    ownerLabel: String(r.owner_label),
    summary: String(r.summary),
    openedAt: new Date(r.opened_at as string | Date).toISOString(),
    closedAt: r.closed_at ? new Date(r.closed_at as string | Date).toISOString() : null,
  }));
}

export async function createReleaseRecord(
  pool: Pool,
  input: {
    actorId: string;
    versionLabel: string;
    channel?: string;
    notes?: string;
    acceptanceRef?: string;
  },
) {
  const versionLabel = String(input.versionLabel).trim();
  if (versionLabel.length < 1) throw new TenantAccessError('RELEASE_INVALID', 'version required');
  const id = newId();
  await pool.query(
    `INSERT INTO platform_release_records
      (id, version_label, channel, notes, acceptance_ref, recorded_by_platform_account_id)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [
      id,
      versionLabel,
      input.channel ?? 'local',
      String(input.notes ?? ''),
      String(input.acceptanceRef ?? ''),
      input.actorId,
    ],
  );
  await writeAudit(pool, {
    actorId: input.actorId,
    action: 'platform.release.record',
    outcome: 'ok',
    meta: { id, versionLabel },
  });
  return { id };
}

export async function listReleaseRecords(pool: Pool) {
  const result = await pool.query(
    `SELECT * FROM platform_release_records ORDER BY released_at DESC LIMIT 100`,
  );
  return result.rows.map((r) => ({
    id: String(r.id),
    versionLabel: String(r.version_label),
    channel: String(r.channel),
    notes: String(r.notes),
    acceptanceRef: String(r.acceptance_ref),
    releasedAt: new Date(r.released_at as string | Date).toISOString(),
  }));
}

export async function getOperatorPreferences(pool: Pool, accountId: string) {
  const result = await pool.query(
    `SELECT * FROM platform_operator_preferences WHERE account_id = $1`,
    [accountId],
  );
  if (!result.rowCount) {
    return {
      accountId,
      notifyEmail: true,
      notifySecurity: true,
      notifyBilling: false,
      updatedAt: null as string | null,
    };
  }
  const r = result.rows[0]!;
  return {
    accountId,
    notifyEmail: Boolean(r.notify_email),
    notifySecurity: Boolean(r.notify_security),
    notifyBilling: Boolean(r.notify_billing),
    updatedAt: new Date(r.updated_at as string | Date).toISOString(),
  };
}

export async function upsertOperatorPreferences(
  pool: Pool,
  input: {
    accountId: string;
    notifyEmail: boolean;
    notifySecurity: boolean;
    notifyBilling: boolean;
  },
) {
  await pool.query(
    `INSERT INTO platform_operator_preferences (account_id, notify_email, notify_security, notify_billing, updated_at)
     VALUES ($1,$2,$3,$4,now())
     ON CONFLICT (account_id) DO UPDATE SET
       notify_email = EXCLUDED.notify_email,
       notify_security = EXCLUDED.notify_security,
       notify_billing = EXCLUDED.notify_billing,
       updated_at = now()`,
    [input.accountId, input.notifyEmail, input.notifySecurity, input.notifyBilling],
  );
  await writeAudit(pool, {
    actorId: input.accountId,
    action: 'platform.operator.preferences',
    outcome: 'ok',
    meta: {
      notifyEmail: input.notifyEmail,
      notifySecurity: input.notifySecurity,
      notifyBilling: input.notifyBilling,
    },
  });
  return getOperatorPreferences(pool, input.accountId);
}

export async function listOwnSecurityHistory(pool: Pool, accountId: string, limit = 30) {
  return listPlatformAuditEvents(pool, { limit, actionPrefix: 'platform.' }).then((rows) =>
    rows.filter((r) => r.actorId === accountId),
  );
}

export async function getPlatformReportsBundle(pool: Pool) {
  const [analytics, backups, incidents, releases] = await Promise.all([
    getPlatformAnalyticsSummary(pool),
    listBackupSets(pool),
    listIncidents(pool),
    listReleaseRecords(pool),
  ]);
  return {
    generatedAt: new Date().toISOString(),
    analytics,
    backupCount: backups.length,
    openIncidents: incidents.filter((i) => i.status !== 'closed').length,
    releaseCount: releases.length,
  };
}

// silence unused helper lint if tree-shaken oddly
void mapRowDates;
