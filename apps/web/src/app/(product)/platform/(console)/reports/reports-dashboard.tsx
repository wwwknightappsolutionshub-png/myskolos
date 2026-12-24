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

type ReportBundle = {
  generatedAt: string;
  analytics: AnalyticsSummary;
  backupCount: number;
  openIncidents: number;
  releaseCount: number;
};

type LifecycleRow = { lifecycle_state: string; count: number };

type UsageReport = {
  generatedAt: string;
  fleet: {
    studentsCount: number;
    schoolAccountsActive: number;
    teachersCount: number;
    guardiansCount: number;
    staffCount: number;
    activeTenants: number;
    tenantsWithRollups: number;
  };
  schools: Array<{
    slug: string;
    displayName: string;
    lifecycleState: string;
    schoolAccountsActive: number;
    studentsCount: number;
    lastJobStatus: string;
  }>;
};

function asNumber(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeAnalytics(raw: Partial<AnalyticsSummary> | undefined): AnalyticsSummary {
  return {
    tenants: {
      registered: asNumber(raw?.tenants?.registered),
      active: asNumber(raw?.tenants?.active),
      pending: asNumber(raw?.tenants?.pending),
      other: asNumber(raw?.tenants?.other),
    },
    grants: {
      pending: asNumber(raw?.grants?.pending),
      approved: asNumber(raw?.grants?.approved),
      breakGlass: asNumber(raw?.grants?.breakGlass),
    },
    platformAccounts: {
      total: asNumber(raw?.platformAccounts?.total),
      mfaEnabled: asNumber(raw?.platformAccounts?.mfaEnabled),
      suspended: asNumber(raw?.platformAccounts?.suspended),
    },
    auditLast24h: asNumber(raw?.auditLast24h),
    workerReceipts: asNumber(raw?.workerReceipts),
  };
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
          <linearGradient id={`rpt-mfa-${gid}`} x1="0" y1="0" x2="1" y2="1">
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
          stroke={`url(#rpt-mfa-${gid})`}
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

/**
 * Live platform report pack — charts from /reports/bundle + registry.
 * No pupil/finance exports; no invented trend series.
 */
export function ReportsDashboard() {
  const [bundle, setBundle] = useState<ReportBundle | null>(null);
  const [usageReport, setUsageReport] = useState<UsageReport | null>(null);
  const [lifecycleRows, setLifecycleRows] = useState<LifecycleRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [csvBusy, setCsvBusy] = useState(false);
  const [lifeCsvBusy, setLifeCsvBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [reportRes, usageRes, tenantsRes] = await Promise.all([
        ccGet<{ report: ReportBundle }>('/reports/bundle'),
        ccGet<{ report: UsageReport }>('/reports/usage').catch(() => null),
        browserApi('/platform/tenants', { method: 'GET', csrf: false }),
      ]);
      if (usageRes?.report) {
        setUsageReport(usageRes.report);
      } else {
        setUsageReport(null);
      }
      const raw = reportRes.report;
      setBundle({
        generatedAt: String(raw.generatedAt ?? new Date().toISOString()),
        analytics: normalizeAnalytics(raw.analytics),
        backupCount: asNumber(raw.backupCount),
        openIncidents: asNumber(raw.openIncidents),
        releaseCount: asNumber(raw.releaseCount),
      });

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
    } catch (e) {
      setBundle(null);
      setLifecycleRows([]);
      setError(e instanceof Error ? e.message : 'Unable to load report bundle');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function downloadCsv(path: string, filename: string) {
    const res = await browserApi(path, { method: 'GET', csrf: false });
    if (!res.ok) throw new Error(`CSV export failed (${res.status})`);
    const text = await res.text();
    const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function downloadUsageCsv() {
    setCsvBusy(true);
    try {
      await downloadCsv('/platform/cc/reports/usage.csv', 'platform-usage-aggregates.csv');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'CSV export failed');
    } finally {
      setCsvBusy(false);
    }
  }

  async function downloadLifecycleCsv() {
    setLifeCsvBusy(true);
    try {
      await downloadCsv('/platform/cc/reports/lifecycle.csv', 'platform-lifecycle-registry.csv');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'CSV export failed');
    } finally {
      setLifeCsvBusy(false);
    }
  }

  const analytics = bundle?.analytics;
  const schoolSegments = useMemo(() => {
    if (!analytics) return [];
    return [
      { label: 'Active', value: analytics.tenants.active, color: '#0f6b4c' },
      { label: 'Pending', value: analytics.tenants.pending, color: '#8a5a00' },
      { label: 'Other', value: analytics.tenants.other, color: '#004e89' },
    ];
  }, [analytics]);

  const grantRows = useMemo(() => {
    if (!analytics) return [];
    return [
      { label: 'Pending', value: analytics.grants.pending, color: '#8a5a00' },
      { label: 'Approved', value: analytics.grants.approved, color: '#0f6b4c' },
      { label: 'Break-glass', value: analytics.grants.breakGlass, color: '#9b1c1c' },
    ];
  }, [analytics]);

  const opsMax = Math.max(
    bundle?.backupCount ?? 0,
    bundle?.openIncidents ?? 0,
    bundle?.releaseCount ?? 0,
    analytics?.auditLast24h ?? 0,
    1,
  );

  return (
    <div className="ms-rpt ms-plat-desk-stack">
      <PlatformDeskCallout>
        Report pack pulls live control-plane queries only — no pupil names, fee rows, or cross-tenant
        directory exports (B4 rollups are aggregate counts).
      </PlatformDeskCallout>
      <header className="ms-an-toolbar">
        <div>
          <p className="ms-an-live">
            {loading
              ? 'Generating report pack…'
              : error
                ? 'Report pack unavailable'
                : 'Live report pack'}
          </p>
          {bundle?.generatedAt ? (
            <p className="ms-an-fresh">
              Bundle generated <time dateTime={bundle.generatedAt}>{bundle.generatedAt}</time>
            </p>
          ) : null}
        </div>
        <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </Button>
      </header>

      {error ? <Alert tone="error">{error}</Alert> : null}

      {bundle && analytics ? (
        <>
          <PlatformDeskCategory title="Operations headlines" description="Counters bundled for this refresh">
            <section className="ms-an-kpis" aria-label="Operations report headlines">
              <article className="ms-an-kpi">
                <span className="ms-an-kpi-label">Backup inventory</span>
                <strong className="ms-an-kpi-value">{bundle.backupCount}</strong>
                <span className="ms-an-kpi-note">Recorded backup sets</span>
              </article>
              <article
                className="ms-an-kpi"
                data-tone={bundle.openIncidents > 0 ? 'warn' : undefined}
              >
                <span className="ms-an-kpi-label">Open incidents</span>
                <strong className="ms-an-kpi-value">{bundle.openIncidents}</strong>
                <span className="ms-an-kpi-note">Not closed</span>
              </article>
              <article className="ms-an-kpi">
                <span className="ms-an-kpi-label">Release records</span>
                <strong className="ms-an-kpi-value">{bundle.releaseCount}</strong>
                <span className="ms-an-kpi-note">Control-plane releases</span>
              </article>
              <article className="ms-an-kpi">
                <span className="ms-an-kpi-label">Audit (24h)</span>
                <strong className="ms-an-kpi-value">{analytics.auditLast24h}</strong>
                <span className="ms-an-kpi-note">From report analytics</span>
              </article>
            </section>
          </PlatformDeskCategory>

          <PlatformDeskDisclosure summary="Operations snapshot (relative scale)">
            <section className="ms-an-card" aria-labelledby="rpt-ops-heading">
              <header className="ms-an-card-head">
                <h2 id="rpt-ops-heading">Operations snapshot</h2>
                <p>Relative scale of live ops counters in this bundle</p>
              </header>
              <BarList
                ariaLabel="Operations counters"
                max={opsMax}
                rows={[
                  { label: 'Backup sets', value: bundle.backupCount, color: '#004e89' },
                  {
                    label: 'Open incidents',
                    value: bundle.openIncidents,
                    color: bundle.openIncidents > 0 ? '#8a5a00' : '#0f6b4c',
                  },
                  { label: 'Release records', value: bundle.releaseCount, color: '#007ea7' },
                  { label: 'Audit events (24h)', value: analytics.auditLast24h, color: '#00203f' },
                ]}
              />
            </section>
          </PlatformDeskDisclosure>

          <PlatformDeskCategory title="Report sections" description="Lifecycle, access posture, grants, distribution">
          <div className="ms-an-grid">
            <section className="ms-an-card" aria-labelledby="rpt-life-heading">
              <header className="ms-an-card-head">
                <h2 id="rpt-life-heading">School lifecycle report</h2>
                <p>Registry mix plus CSV of slug, host, and lifecycle — no credentials</p>
              </header>
              <DonutChart segments={schoolSegments} label="School lifecycle mix" />
              <p className="ms-rpt-meta">
                Registered <strong>{analytics.tenants.registered}</strong> · Workers{' '}
                <strong>{analytics.workerReceipts}</strong>
              </p>
              <p className="ms-cc-page-actions" style={{ marginTop: '0.75rem' }}>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={lifeCsvBusy}
                  onClick={() => void downloadLifecycleCsv()}
                >
                  {lifeCsvBusy ? 'Preparing CSV…' : 'Download lifecycle CSV'}
                </Button>
                <a className="ms-cc-page-btn" href="/platform/reports/lifecycle">
                  Full export
                </a>
              </p>
            </section>

            <section className="ms-an-card" aria-labelledby="rpt-mfa-heading">
              <header className="ms-an-card-head">
                <h2 id="rpt-mfa-heading">Platform access posture</h2>
                <p>Platform operator MFA only — school accounts stay in tenant DBs</p>
              </header>
              <MfaRing
                enabled={analytics.platformAccounts.mfaEnabled}
                total={analytics.platformAccounts.total}
              />
              <p className="ms-rpt-meta">
                Accounts <strong>{analytics.platformAccounts.total}</strong> · Suspended{' '}
                <strong>{analytics.platformAccounts.suspended}</strong>
              </p>
            </section>

            <section className="ms-an-card" aria-labelledby="rpt-grants-heading">
              <header className="ms-an-card-head">
                <h2 id="rpt-grants-heading">Support-grant report</h2>
                <p>Live grant aggregates from the report bundle</p>
              </header>
              <BarList
                ariaLabel="Support grants"
                max={Math.max(...grantRows.map((r) => r.value), 1)}
                rows={grantRows}
              />
            </section>

            <section className="ms-an-card ms-an-card--wide" aria-labelledby="rpt-dist-heading">
              <header className="ms-an-card-head">
                <h2 id="rpt-dist-heading">Lifecycle distribution</h2>
                <p>Per-state counts from the tenant registry</p>
              </header>
              {lifecycleRows.length === 0 ? (
                <p className="ms-an-empty">No lifecycle rows available.</p>
              ) : (
                <BarList
                  ariaLabel="Schools by lifecycle"
                  max={lifecycleRows.reduce((m, r) => Math.max(m, r.count), 0)}
                  rows={lifecycleRows.map((r) => ({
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
              )}
            </section>
          </div>
          </PlatformDeskCategory>
        </>
      ) : null}

      {!loading && !bundle && !error ? (
        <p className="ms-an-empty">No report bundle returned.</p>
      ) : null}

      {usageReport ? (
        <PlatformDeskDisclosure summary="Account &amp; usage aggregates (B4 fleet table)">
        <section className="ms-an-card" aria-labelledby="rpt-usage-heading">
          <header className="ms-an-card-head">
            <h2 id="rpt-usage-heading">Account &amp; usage aggregates (B4)</h2>
            <p>
              Counts from <code>tenant_usage_rollups</code> — no pupil names or finance rows (ADR-017).
            </p>
          </header>
          <div className="ms-an-kpis" aria-label="Fleet usage totals">
            <article className="ms-an-kpi">
              <span className="ms-an-kpi-label">Student profiles</span>
              <strong className="ms-an-kpi-value">{usageReport.fleet.studentsCount}</strong>
            </article>
            <article className="ms-an-kpi">
              <span className="ms-an-kpi-label">School accounts</span>
              <strong className="ms-an-kpi-value">{usageReport.fleet.schoolAccountsActive}</strong>
            </article>
            <article className="ms-an-kpi">
              <span className="ms-an-kpi-label">Schools with rollups</span>
              <strong className="ms-an-kpi-value">{usageReport.fleet.tenantsWithRollups}</strong>
            </article>
          </div>
          <div className="ms-cc-page-actions" style={{ marginTop: '0.75rem' }}>
            <Button type="button" disabled={csvBusy} onClick={() => void downloadUsageCsv()}>
              {csvBusy ? 'Preparing CSV…' : 'Download usage CSV'}
            </Button>
            <a className="ms-cc-page-btn" href="/platform/users/fleet">
              Fleet table
            </a>
          </div>
          <div className="ms-cc-table-wrap" style={{ marginTop: '1rem' }}>
            <table className="ms-cc-table">
              <thead>
                <tr>
                  <th scope="col">School</th>
                  <th scope="col">Lifecycle</th>
                  <th scope="col">Accounts</th>
                  <th scope="col">Students</th>
                  <th scope="col">Rollup</th>
                </tr>
              </thead>
              <tbody>
                {usageReport.schools.slice(0, 25).map((s) => (
                  <tr key={s.slug}>
                    <td>{s.displayName || s.slug}</td>
                    <td>{s.lifecycleState}</td>
                    <td>{s.schoolAccountsActive}</td>
                    <td>{s.studentsCount}</td>
                    <td>{s.lastJobStatus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="ms-cc-freshness">
            Generated <time dateTime={usageReport.generatedAt}>{usageReport.generatedAt}</time>
          </p>
        </section>
        </PlatformDeskDisclosure>
      ) : null}

      <PlatformDeskDisclosure summary="Exports &amp; deferred reports">
      <section className="ms-an-gaps" aria-labelledby="rpt-gaps-heading">
        <header className="ms-an-card-head">
          <h2 id="rpt-gaps-heading">Exports &amp; deferred reports</h2>
          <p>Honest status — no download of pupil or finance data from this surface</p>
        </header>
        <ul>
          <li>
            <strong>Lifecycle file export</strong>
            <span>
              Connected — hosts and states only (
              <a href="/platform/reports/lifecycle">open export</a>)
            </span>
          </li>
          <li>
            <strong>Cross-tenant user directory</strong>
            <span>Still blocked (OD-02) — B4 aggregate CSV is available above</span>
          </li>
          <li>
            <strong>Security trend pack</strong>
            <span>
              Control-plane day series connected — not SIEM (
              <a href="/platform/reports/security-trends">open trends</a>)
            </span>
          </li>
          <li>
            <strong>Export history</strong>
            <span>RESTRICTED until dual-control export audit exists</span>
          </li>
        </ul>
      </section>
      </PlatformDeskDisclosure>
    </div>
  );
}
