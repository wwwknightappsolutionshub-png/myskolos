'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button } from '@myskolos/ui';
import { ccGet } from '@/lib/platform-cc-api';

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
    return <p className="ms-cc-freshness">Loading revenue metrics…</p>;
  }

  if (error) {
    return (
      <Alert tone="danger">
        <strong>MRR dashboard unavailable</strong>
        <p>{error}</p>
        <div className="ms-cc-page-actions" style={{ marginTop: '0.75rem' }}>
          <Button type="button" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      </Alert>
    );
  }

  if (!data) return null;

  const maxTrend = Math.max(1, ...data.trend6m.map((t) => t.paidMinor));

  return (
    <div className="ms-mrr-dashboard" data-asof={data.asOf}>
      <section className="ms-an-kpis" aria-label="Revenue summary">
        <article className="ms-an-kpi">
          <span className="ms-an-kpi-label">MRR</span>
          <strong className="ms-an-kpi-value">{formatMinor(data.mrrMinor, data.currency)}</strong>
          <span className="ms-an-kpi-note">Active + trial on ACTIVE schools</span>
        </article>
        <article className="ms-an-kpi">
          <span className="ms-an-kpi-label">ARR (indicator)</span>
          <strong className="ms-an-kpi-value">{formatMinor(data.arrMinor, data.currency)}</strong>
          <span className="ms-an-kpi-note">MRR × 12 — planning only</span>
        </article>
        <article className="ms-an-kpi">
          <span className="ms-an-kpi-label">Paying schools</span>
          <strong className="ms-an-kpi-value">{data.activeSubscribers}</strong>
          <span className="ms-an-kpi-note">{data.trialSubscribers} on trial</span>
        </article>
        <article className="ms-an-kpi">
          <span className="ms-an-kpi-label">Cash (30d)</span>
          <strong className="ms-an-kpi-value">{formatMinor(data.paidLast30DaysMinor, data.currency)}</strong>
          <span className="ms-an-kpi-note">{data.paidLast30DaysCount} paid SaaS invoices</span>
        </article>
      </section>

      <section className="ms-an-card ms-an-card--wide" aria-labelledby="mrr-plan-mix">
        <header className="ms-an-card-head">
          <h2 id="mrr-plan-mix">MRR by plan</h2>
        </header>
        {data.byPlan.length === 0 ? (
          <p className="ms-desk-note">No active entitlements yet. Assign plans on the billing desk.</p>
        ) : (
          <table className="ms-cc-table">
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
                    <span className="ms-cc-freshness"> · {row.planCode}</span>
                  </td>
                  <td>{row.schoolCount}</td>
                  <td>{formatMinor(row.mrrMinor, row.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="ms-an-card ms-an-card--wide" aria-labelledby="mrr-cash-trend">
        <header className="ms-an-card-head">
          <h2 id="mrr-cash-trend">SaaS cash collected (6 months)</h2>
        </header>
        <p className="ms-desk-note">
          From control-plane subscription records marked paid_manual or paid_paystack — not parent
          school fees.
        </p>
        <ul className="ms-an-bars" aria-label="Six month paid invoice totals">
          {data.trend6m.map((point) => (
            <li key={point.month}>
              <div className="ms-an-bar-meta">
                <span>{point.month}</span>
                <strong>
                  {formatMinor(point.paidMinor, data.currency)}
                  {point.paidCount > 0 ? ` · ${point.paidCount}` : ''}
                </strong>
              </div>
              <div className="ms-an-bar-track" aria-hidden="true">
                <div
                  className="ms-an-bar-fill"
                  style={{ width: `${Math.round((point.paidMinor / maxTrend) * 100)}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="ms-an-card" aria-label="Fleet billing signals">
        <ul className="ms-cc-kv-list">
          <li>
            <span>ACTIVE schools (registry)</span>
            <strong>{data.activeTenants}</strong>
          </li>
          <li>
            <span>Suspended</span>
            <strong>{data.suspendedTenants}</strong>
          </li>
          <li>
            <span>Overdue SaaS invoices</span>
            <strong>{data.overdueInvoices}</strong>
          </li>
        </ul>
        <p className="ms-cc-freshness">
          As of <time dateTime={data.asOf}>{data.asOf}</time>
        </p>
        <Button type="button" onClick={() => void load()}>
          Refresh
        </Button>
      </section>
    </div>
  );
}