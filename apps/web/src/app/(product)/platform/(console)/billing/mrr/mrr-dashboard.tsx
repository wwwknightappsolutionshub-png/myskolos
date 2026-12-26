'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Button } from '@myskolos/ui';
import { ccGet } from '@/lib/platform-cc-api';
import { PlatformDeskCallout, PlatformSection, PlatformTableRegion } from '../../platform-desk';
import { PlatformMetricCard, PlatformMetricGrid } from '../../platform-layout';

type MrrDashboard = {
  asOf: string;
  currency: string;
  mrrMinor: number;
  arrMinor: number;
  activeSubscribers: number;
  activeTenants: number;
  suspendedTenants: number;
  trialSubscribers: number;
  overdueInvoices: number;
  paidLast30DaysMinor: number;
  paidLast30DaysCount: number;
  byPlan: Array<{
    planCode: string;
    planName: string;
    schoolCount: number;
    mrrMinor: number;
    currency: string;
  }>;
  trend6m: Array<{ month: string; paidMinor: number; paidCount: number }>;
};

function formatMinor(amountMinor: number, currency: string): string {
  const major = amountMinor / 100;
  try {
    return new Intl.NumberFormat('en-NG', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(major);
  } catch {
    return `${currency} ${major.toFixed(0)}`;
  }
}

export function MrrDashboard() {
  const [data, setData] = useState<MrrDashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await ccGet<{ dashboard: MrrDashboard }>('/billing/mrr');
      setData(res.dashboard);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load MRR dashboard');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return <p className="ms-ov-quiet">Loading revenue metrics…</p>;
  }

  if (error) {
    return (
      <Alert tone="error">
        <strong>MRR dashboard unavailable</strong>
        <p>{error}</p>
        <div className="ms-plat-inline-filter" style={{ marginTop: '0.75rem' }}>
          <Button type="button" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      </Alert>
    );
  }

  if (!data) return null;

  const maxTrend = Math.max(1, ...data.trend6m.map((t) => t.paidMinor));
  const asOfLabel = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(data.asOf));

  return (
    <div className="ms-mrr-dashboard ms-plat-panel-stack" data-asof={data.asOf}>
      <PlatformDeskCallout>
        Control-plane SaaS ledger only (ADR-017 B4). These totals are not school fee collection or
        pupil-level finance.
      </PlatformDeskCallout>

      <PlatformSection
        title="Revenue snapshot"
        description={`As of ${asOfLabel}`}
        actions={
          <Button type="button" variant="secondary" disabled={loading} onClick={() => void load()}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </Button>
        }
      >
        <PlatformMetricGrid>
          <PlatformMetricCard
            label="MRR"
            value={formatMinor(data.mrrMinor, data.currency)}
            note="Active + trial on ACTIVE schools"
          />
          <PlatformMetricCard
            label="ARR (indicator)"
            value={formatMinor(data.arrMinor, data.currency)}
            note="MRR × 12 — planning only"
            textValue
          />
          <PlatformMetricCard
            label="Paying schools"
            value={data.activeSubscribers}
            note={`${data.trialSubscribers} on trial`}
          />
          <PlatformMetricCard
            label="Cash (30d)"
            value={formatMinor(data.paidLast30DaysMinor, data.currency)}
            note={`${data.paidLast30DaysCount} paid SaaS invoices`}
            textValue
          />
        </PlatformMetricGrid>
      </PlatformSection>

      <PlatformSection
        id="mrr-plan-mix"
        title="MRR by plan"
        description="Weighted by active entitlements on ACTIVE tenants."
        actions={
          <Link href="/platform/billing#billing-subscriptions" className="ms-plat-section-cta">
            Billing desk
          </Link>
        }
      >
        {data.byPlan.length === 0 ? (
          <p className="ms-empty ms-mrr-empty">
            No active entitlements yet.{' '}
            <Link href="/platform/billing#billing-subscriptions">Assign plans on the billing desk</Link>.
          </p>
        ) : (
          <PlatformTableRegion>
            <table className="ms-plat-table">
              <thead>
                <tr>
                  <th scope="col">Plan</th>
                  <th scope="col">Schools</th>
                  <th scope="col">MRR</th>
                </tr>
              </thead>
              <tbody>
                {data.byPlan.map((row) => (
                  <tr key={row.planCode}>
                    <td>
                      <strong>{row.planName}</strong>
                      <span className="ms-mrr-plan-code"> {row.planCode}</span>
                    </td>
                    <td>{row.schoolCount}</td>
                    <td className="ms-mrr-numeric">{formatMinor(row.mrrMinor, row.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </PlatformTableRegion>
        )}
      </PlatformSection>

      <PlatformSection
        id="mrr-cash-trend"
        title="SaaS cash collected (6 months)"
        description="Subscription rows marked paid_manual or paid_paystack — not parent school fees."
      >
        <ul className="ms-an-bars ms-plat-mrr-bars" aria-label="Six month paid invoice totals">
          {data.trend6m.map((point) => (
            <li key={point.month}>
              <div className="ms-an-bar-meta">
                <span>{point.month}</span>
                <strong>
                  {formatMinor(point.paidMinor, data.currency)}
                  {point.paidCount > 0 ? ` · ${point.paidCount} invoices` : ''}
                </strong>
              </div>
              <div className="ms-an-bar-track" aria-hidden="true">
                <div
                  className="ms-an-bar-fill"
                  style={{
                    width: `${Math.round((point.paidMinor / maxTrend) * 100)}%`,
                    background: 'var(--ms-cyan)',
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
      </PlatformSection>

      <PlatformSection title="Fleet billing signals" description="Tenant registry health — not per-school ledgers.">
        <PlatformMetricGrid>
          <PlatformMetricCard label="ACTIVE schools" value={data.activeTenants} note="In registry" />
          <PlatformMetricCard label="Suspended" value={data.suspendedTenants} />
          <PlatformMetricCard label="Overdue SaaS invoices" value={data.overdueInvoices} />
        </PlatformMetricGrid>
      </PlatformSection>
    </div>
  );
}