'use client';

import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Alert, Button } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { ccGet } from '@/lib/platform-cc-api';
import {
  PlatformDeskCallout,
  PlatformDeskCategory,
  PlatformDeskDisclosure,
} from '../platform-desk';

type TenantSlice = {
  registered: number;
  active: number;
  pending: number;
  other: number;
};

type GrantSlice = {
  pending: number;
  approved: number;
  breakGlass: number;
};

type AccountSlice = {
  total: number;
  mfaEnabled: number;
  suspended: number;
};

type AnalyticsSummary = {
  tenants: TenantSlice;
  grants: GrantSlice;
  platformAccounts: AccountSlice;
  auditLast24h: number;
  workerReceipts: number;
};

type LifecycleRow = { lifecycle_state: string; count: number };

function asNumber(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function DonutChart({
  segments,
  label,
}: {
  segments: Array<{ label: string; value: number; color: string }>;
  label: string;
}) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  const r = 42;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const arcs =
    total <= 0
      ? null
      : segments.map((seg) => {
          const len = (seg.value / total) * c;
          const dash = `${len} ${c - len}`;
          const el = (
            <circle
              key={seg.label}
              r={r}
              cx="50"
              cy="50"
              fill="transparent"
              stroke={seg.color}
              strokeWidth="14"
              strokeDasharray={dash}
              strokeDashoffset={-offset}
              strokeLinecap="butt"
            />
          );
          offset += len;
          return el;
        });

  return (
    <div className="ms-an-donut" role="img" aria-label={label}>
      <svg viewBox="0 0 100 100" className="ms-an-donut-svg" aria-hidden="true">
        <circle r={r} cx="50" cy="50" fill="transparent" stroke="var(--ms-line)" strokeWidth="14" />
        {arcs}
      </svg>
      <div className="ms-an-donut-center">
        <strong>{total}</strong>
        <span>total</span>
      </div>
      <ul className="ms-an-legend">
        {segments.map((seg) => (
          <li key={seg.label}>
            <span className="ms-an-swatch" style={{ background: seg.color }} />
            <span>{seg.label}</span>
            <strong>{seg.value}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

function BarList({
  rows,
  max,
  ariaLabel,
}: {
  rows: Array<{ label: string; value: number; color?: string }>;
  max: number;
  ariaLabel: string;
}) {
  const ceiling = Math.max(max, 1);
  return (
    <ul className="ms-an-bars" aria-label={ariaLabel}>
      {rows.map((row) => (
        <li key={row.label}>
          <div className="ms-an-bar-meta">
            <span>{row.label}</span>
            <strong>{row.value}</strong>
          </div>
          <div className="ms-an-bar-track" aria-hidden="true">
            <div
              className="ms-an-bar-fill"
              style={{
                width: `${Math.min(100, (row.value / ceiling) * 100)}%`,
                background: row.color ?? 'var(--ms-navy)',
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

function MfaRing({ enabled, total }: { enabled: number; total: number }) {
  const pct = total > 0 ? Math.round((enabled / total) * 100) : 0;
  const r = 40;
  const c = 2 * Math.PI * r;
  const filled = (pct / 100) * c;
  const gid = useId().replace(/:/g, '');

  return (
    <div className="ms-an-ring" role="img" aria-label={`Platform MFA coverage ${pct}%`}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <defs>
          <linearGradient id={`mfa-${gid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#007ea7" />
            <stop offset="100%" stopColor="#004e89" />
          </linearGradient>
        </defs>
        <circle r={r} cx="50" cy="50" fill="transparent" stroke="var(--ms-line)" strokeWidth="10" />
        <circle
          r={r}
          cx="50"
          cy="50"
          fill="transparent"
          stroke={`url(#mfa-${gid})`}
          strokeWidth="10"
          strokeDasharray={`${filled} ${c - filled}`}
          strokeLinecap="round"
          transform="rotate(-90 50 50)"
        />
      </svg>
      <div className="ms-an-ring-center">
        <strong>{pct}%</strong>
        <span>
          {enabled}/{total} MFA on
        </span>
      </div>
    </div>
  );
}

function LifecycleBars({ rows }: { rows: LifecycleRow[] }) {
  const max = rows.reduce((m, r) => Math.max(m, r.count), 0);
  if (rows.length === 0) {
    return <p className="ms-an-empty">No lifecycle rows in the registry.</p>;
  }
  return (
    <BarList
      ariaLabel="Schools by lifecycle state"
      max={max}
      rows={rows.map((r) => ({
        label: r.lifecycle_state,
        value: r.count,
        color:
          r.lifecycle_state === 'ACTIVE'
            ? '#0f6b4c'
            : r.lifecycle_state.includes('SUSPEND')
              ? '#8a5a00'
              : '#004e89',
      }))}
    />
  );
}

/**
 * Live analytics desk — charts only from control-plane summary / registry.
 * Does not invent login trends, school-account warehouses, or SIEM series.
 */
export function AnalyticsDashboard() {
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [lifecycleRows, setLifecycleRows] = useState<LifecycleRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadedAt, setLoadedAt] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sumRes, tenantsRes] = await Promise.all([
        ccGet<{ summary: AnalyticsSummary }>('/analytics/summary'),
        browserApi('/platform/tenants', { method: 'GET', csrf: false }),
      ]);
      const raw = sumRes.summary;
      const next: AnalyticsSummary = {
        tenants: {
          registered: asNumber(raw.tenants?.registered),
          active: asNumber(raw.tenants?.active),
          pending: asNumber(raw.tenants?.pending),
          other: asNumber(raw.tenants?.other),
        },
        grants: {
          pending: asNumber(raw.grants?.pending),
          approved: asNumber(raw.grants?.approved),
          breakGlass: asNumber(raw.grants?.breakGlass),
        },
        platformAccounts: {
          total: asNumber(raw.platformAccounts?.total),
          mfaEnabled: asNumber(raw.platformAccounts?.mfaEnabled),
          suspended: asNumber(raw.platformAccounts?.suspended),
        },
        auditLast24h: asNumber(raw.auditLast24h),
        workerReceipts: asNumber(raw.workerReceipts),
      };
      setSummary(next);

      if (tenantsRes.ok) {
        const body = (await tenantsRes.json()) as {
          tenants?: Array<{ lifecycle_state: string }>;
        };
        const counts = new Map<string, number>();
        for (const t of body.tenants ?? []) {
          const key = String(t.lifecycle_state || 'UNKNOWN');
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        setLifecycleRows(
          [...counts.entries()]
            .map(([lifecycle_state, count]) => ({ lifecycle_state, count }))
            .sort((a, b) => b.count - a.count || a.lifecycle_state.localeCompare(b.lifecycle_state)),
        );
      } else {
        setLifecycleRows([]);
      }
      setLoadedAt(new Date().toISOString());
    } catch (e) {
      setSummary(null);
      setLifecycleRows([]);
      setError(e instanceof Error ? e.message : 'Unable to load analytics');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const schoolSegments = useMemo(() => {
    if (!summary) return [];
    return [
      { label: 'Active', value: summary.tenants.active, color: '#0f6b4c' },
      { label: 'Pending', value: summary.tenants.pending, color: '#8a5a00' },
      { label: 'Other', value: summary.tenants.other, color: '#004e89' },
    ];
  }, [summary]);

  const grantRows = useMemo(() => {
    if (!summary) return [];
    return [
      { label: 'Pending', value: summary.grants.pending, color: '#8a5a00' },
      { label: 'Approved', value: summary.grants.approved, color: '#0f6b4c' },
      { label: 'Break-glass', value: summary.grants.breakGlass, color: '#9b1c1c' },
    ];
  }, [summary]);

  return (
    <div className="ms-an ms-plat-desk-stack">
      <PlatformDeskCallout>
        Charts use live control-plane summary and tenant registry only — no invented login trends or
        school-account warehouses.
      </PlatformDeskCallout>
      <header className="ms-an-toolbar">
        <div>
          <p className="ms-an-live">
            {loading ? 'Loading live signals…' : error ? 'Live signals unavailable' : 'Live control-plane'}
          </p>
          {loadedAt ? (
            <p className="ms-an-fresh">
              Updated <time dateTime={loadedAt}>{loadedAt}</time>
            </p>
          ) : null}
        </div>
        <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </Button>
      </header>

      {error ? <Alert tone="error">{error}</Alert> : null}

      {summary ? (
        <>
          <PlatformDeskCategory title="Headline metrics" description="Live counters from control-plane tables">
            <section className="ms-an-kpis" aria-label="Headline metrics">
              <article className="ms-an-kpi">
                <span className="ms-an-kpi-label">Registered schools</span>
                <strong className="ms-an-kpi-value">{summary.tenants.registered}</strong>
                <span className="ms-an-kpi-note">Tenant registry</span>
              </article>
              <article className="ms-an-kpi">
                <span className="ms-an-kpi-label">Audit events (24h)</span>
                <strong className="ms-an-kpi-value">{summary.auditLast24h}</strong>
                <span className="ms-an-kpi-note">audit_events</span>
              </article>
              <article className="ms-an-kpi">
                <span className="ms-an-kpi-label">Worker receipts</span>
                <strong className="ms-an-kpi-value">{summary.workerReceipts}</strong>
                <span className="ms-an-kpi-note">Job receipts stored</span>
              </article>
              <article className="ms-an-kpi">
                <span className="ms-an-kpi-label">Platform accounts</span>
                <strong className="ms-an-kpi-value">{summary.platformAccounts.total}</strong>
                <span className="ms-an-kpi-note">
                  {summary.platformAccounts.suspended} suspended
                </span>
              </article>
            </section>
          </PlatformDeskCategory>

          <PlatformDeskCategory title="Visual breakdown" description="Mix, MFA, grants, and lifecycle distribution">
          <div className="ms-an-grid">
            <section className="ms-an-card" aria-labelledby="an-schools-heading">
              <header className="ms-an-card-head">
                <h2 id="an-schools-heading">School network mix</h2>
                <p>Active / pending / other from live registry counts</p>
              </header>
              <DonutChart segments={schoolSegments} label="School lifecycle mix" />
            </section>

            <section className="ms-an-card" aria-labelledby="an-mfa-heading">
              <header className="ms-an-card-head">
                <h2 id="an-mfa-heading">Platform MFA coverage</h2>
                <p>Control-plane administrators only — not school users</p>
              </header>
              <MfaRing
                enabled={summary.platformAccounts.mfaEnabled}
                total={summary.platformAccounts.total}
              />
            </section>

            <section className="ms-an-card" aria-labelledby="an-grants-heading">
              <header className="ms-an-card-head">
                <h2 id="an-grants-heading">Support grants</h2>
                <p>Live grant status aggregates</p>
              </header>
              <BarList
                ariaLabel="Support grants by status"
                max={Math.max(...grantRows.map((r) => r.value), 1)}
                rows={grantRows}
              />
            </section>

            <section className="ms-an-card ms-an-card--wide" aria-labelledby="an-life-heading">
              <header className="ms-an-card-head">
                <h2 id="an-life-heading">Lifecycle distribution</h2>
                <p>Per-state counts from GET /platform/tenants</p>
              </header>
              <LifecycleBars rows={lifecycleRows} />
            </section>
          </div>
          </PlatformDeskCategory>
        </>
      ) : null}

      {!loading && !summary && !error ? (
        <p className="ms-an-empty">No analytics summary returned.</p>
      ) : null}

      <PlatformDeskDisclosure summary="Pipelines not connected yet">
        <section className="ms-an-gaps" aria-labelledby="an-gaps-heading">
          <header className="ms-an-card-head">
            <h2 id="an-gaps-heading">Not connected yet</h2>
            <p>No charts invented for missing pipelines</p>
          </header>
          <ul>
            <li>
              <strong>Login success/failure trends</strong>
              <span>Needs metrics / SIEM time series</span>
            </li>
            <li>
              <strong>School-account warehouse</strong>
              <span>School accounts stay in tenant DBs (OD-02)</span>
            </li>
            <li>
              <strong>Session anomalies</strong>
              <span>Anomaly detection not productised</span>
            </li>
            <li>
              <strong>API usage &amp; capacity</strong>
              <span>
                Day series on <a href="/platform/analytics/api-usage">API activity</a> — capacity SIEM
                not exposed
              </span>
            </li>
          </ul>
        </section>
      </PlatformDeskDisclosure>
    </div>
  );
}
