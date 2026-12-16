import type { Pool } from 'pg';

export type PlatformMrrByPlan = {
  planId: string;
  planCode: string;
  planName: string;
  schoolCount: number;
  mrrMinor: number;
  currency: string;
};

export type PlatformMrrTrendPoint = {
  month: string;
  paidMinor: number;
  paidCount: number;
};

export type PlatformMrrDashboard = {
  asOf: string;
  currency: string;
  mrrMinor: number;
  arrMinor: number;
  activeSubscribers: number;
  activeTenants: number;
  suspendedTenants: number;
  trialSubscribers: number;
  overdueInvoices: number;
  byPlan: PlatformMrrByPlan[];
  paidLast30DaysMinor: number;
  paidLast30DaysCount: number;
  trend6m: PlatformMrrTrendPoint[];
};

function monthKey(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/**
 * SaaS MRR from control plane only (ADR-017 B4) — active entitlements × plan monthly price
 * on ACTIVE tenants; cash collected from platform_subscription_records (not school fees).
 */
export async function getPlatformMrrDashboard(pool: Pool): Promise<PlatformMrrDashboard> {
  const asOf = new Date();

  const core = await pool.query<{
    mrr_minor: string;
    active_subscribers: string;
    trial_subscribers: string;
    currency: string;
  }>(`
    SELECT
      COALESCE(SUM(
        CASE
          WHEN e.status = 'active' THEN GREATEST(p.monthly_price_minor, 0)
          WHEN e.status = 'trial' THEN GREATEST(p.monthly_price_minor, 0)
          ELSE 0
        END
      ), 0)::bigint AS mrr_minor,
      COUNT(DISTINCT e.tenant_id) FILTER (WHERE e.status = 'active')::bigint AS active_subscribers,
      COUNT(DISTINCT e.tenant_id) FILTER (WHERE e.status = 'trial')::bigint AS trial_subscribers,
      COALESCE(MAX(p.currency), 'NGN') AS currency
    FROM tenant_entitlements e
    JOIN platform_plans p ON p.id = e.plan_id
    JOIN tenants t ON t.id = e.tenant_id
    WHERE t.lifecycle_state = 'ACTIVE'
      AND e.status IN ('active', 'trial')
  `);

  const lifecycle = await pool.query<{
    active_tenants: string;
    suspended_tenants: string;
  }>(`
    SELECT
      COUNT(*) FILTER (WHERE lifecycle_state = 'ACTIVE')::bigint AS active_tenants,
      COUNT(*) FILTER (WHERE lifecycle_state IN ('SUSPENDED', 'SUSPENDING'))::bigint AS suspended_tenants
    FROM tenants
  `);

  const byPlanRes = await pool.query<{
    plan_id: string;
    plan_code: string;
    plan_name: string;
    currency: string;
    school_count: string;
    mrr_minor: string;
  }>(`
    SELECT
      p.id AS plan_id,
      p.code AS plan_code,
      p.name AS plan_name,
      p.currency,
      COUNT(DISTINCT e.tenant_id)::bigint AS school_count,
      COALESCE(SUM(GREATEST(p.monthly_price_minor, 0)), 0)::bigint AS mrr_minor
    FROM tenant_entitlements e
    JOIN platform_plans p ON p.id = e.plan_id
    JOIN tenants t ON t.id = e.tenant_id
    WHERE t.lifecycle_state = 'ACTIVE' AND e.status IN ('active', 'trial')
    GROUP BY p.id, p.code, p.name, p.currency
    ORDER BY mrr_minor DESC, p.code ASC
  `);

  const cash30 = await pool.query<{ paid_minor: string; paid_count: string }>(`
    SELECT
      COALESCE(SUM(amount_minor), 0)::bigint AS paid_minor,
      COUNT(*)::bigint AS paid_count
    FROM platform_subscription_records
    WHERE status IN ('paid_manual', 'paid_paystack')
      AND updated_at >= (now() AT TIME ZONE 'utc') - INTERVAL '30 days'
  `);

  const overdue = await pool.query<{ c: string }>(`
    SELECT COUNT(*)::bigint AS c FROM platform_subscription_records WHERE status = 'overdue'
  `);

  const trendRes = await pool.query<{ month: string; paid_minor: string; paid_count: string }>(`
    SELECT
      to_char(date_trunc('month', updated_at AT TIME ZONE 'utc'), 'YYYY-MM') AS month,
      COALESCE(SUM(amount_minor), 0)::bigint AS paid_minor,
      COUNT(*)::bigint AS paid_count
    FROM platform_subscription_records
    WHERE status IN ('paid_manual', 'paid_paystack')
      AND updated_at >= (now() AT TIME ZONE 'utc') - INTERVAL '6 months'
    GROUP BY 1
    ORDER BY 1 ASC
  `);

  const row = core.rows[0]!;
  const mrrMinor = Number(row.mrr_minor);
  const currency = String(row.currency || 'NGN');

  const months: string[] = [];
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth() - i, 1));
    months.push(monthKey(d));
  }
  const trendMap = new Map(
    trendRes.rows.map((r) => [
      r.month,
      { month: r.month, paidMinor: Number(r.paid_minor), paidCount: Number(r.paid_count) },
    ]),
  );
  const trend6m: PlatformMrrTrendPoint[] = months.map((month) =>
    trendMap.get(month) ?? { month, paidMinor: 0, paidCount: 0 },
  );

  return {
    asOf: asOf.toISOString(),
    currency,
    mrrMinor,
    arrMinor: mrrMinor * 12,
    activeSubscribers: Number(row.active_subscribers),
    trialSubscribers: Number(row.trial_subscribers),
    activeTenants: Number(lifecycle.rows[0]?.active_tenants ?? 0),
    suspendedTenants: Number(lifecycle.rows[0]?.suspended_tenants ?? 0),
    overdueInvoices: Number(overdue.rows[0]?.c ?? 0),
    byPlan: byPlanRes.rows.map((r) => ({
      planId: String(r.plan_id),
      planCode: String(r.plan_code),
      planName: String(r.plan_name),
      schoolCount: Number(r.school_count),
      mrrMinor: Number(r.mrr_minor),
      currency: String(r.currency),
    })),
    paidLast30DaysMinor: Number(cash30.rows[0]?.paid_minor ?? 0),
    paidLast30DaysCount: Number(cash30.rows[0]?.paid_count ?? 0),
    trend6m,
  };
}