'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button } from '@myskolos/ui';
import { ccGet } from '@/lib/platform-cc-api';
import {
  PlatformDeskCallout,
  PlatformDeskCategory,
  PlatformDeskDisclosure,
} from '../../platform-desk';

type Trends = {
  generatedAt: string;
  scopeNote: string;
  days: number;
  totals: {
    failedAuthAttempts: number;
    auditDenials: number;
    grantEvents: number;
    breakGlassEvents: number;
    incidentsOpened: number;
    incidentsOpenNow: number;
  };
  byDay: Array<{
    day: string;
    failedAuthAttempts: number;
    auditDenials: number;
    grantEvents: number;
    breakGlassEvents: number;
    incidentsOpened: number;
  }>;
  deniedByActionPrefix: Array<{ prefix: string; count: number }>;
};

export function SecurityTrendsPanel() {
  const [trends, setTrends] = useState<Trends | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await ccGet<{ trends: Trends }>('/reports/security-trends?days=7');
      setTrends(data.trends);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load security trends');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !trends) {
    return <p className="ms-cc-freshness">Loading security trends…</p>;
  }

  const totals = trends?.totals;

  return (
    <div className="ms-security-trends-panel ms-plat-desk-stack">
      {error ? (
        <Alert tone="error">
          <strong>Error</strong>
          <p>{error}</p>
        </Alert>
      ) : null}
      {trends ? <PlatformDeskCallout>{trends.scopeNote}</PlatformDeskCallout> : null}
      <p className="ms-cc-page-actions">
        <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </Button>
        <a className="ms-cc-page-btn" href="/api/v1/platform/cc/reports/security-trends.csv?days=7">
          Download CSV
        </a>
      </p>

      {totals ? (
        <PlatformDeskCategory title="Trend totals" description="Window aggregate before day breakdown">
          <section className="ms-an-kpis" aria-label="Security trend totals">
            <article className="ms-an-kpi">
              <span className="ms-an-kpi-label">Failed platform logins</span>
              <strong className="ms-an-kpi-value">{totals.failedAuthAttempts}</strong>
            </article>
            <article className="ms-an-kpi">
              <span className="ms-an-kpi-label">Denied audits</span>
              <strong className="ms-an-kpi-value">{totals.auditDenials}</strong>
            </article>
            <article className="ms-an-kpi">
              <span className="ms-an-kpi-label">Grant events</span>
              <strong className="ms-an-kpi-value">{totals.grantEvents}</strong>
            </article>
            <article className="ms-an-kpi">
              <span className="ms-an-kpi-label">Incidents still open</span>
              <strong className="ms-an-kpi-value">{totals.incidentsOpenNow}</strong>
            </article>
          </section>
        </PlatformDeskCategory>
      ) : null}

      <PlatformDeskCategory title="Daily series (UTC)" description="Auth, audit denials, grants, incidents">
      <section className="ms-an-card ms-an-card--wide" aria-labelledby="sec-byday-heading">
        <header className="ms-an-card-head">
          <h2 id="sec-byday-heading">Last {trends?.days ?? 7} days (UTC)</h2>
        </header>
        <div className="ms-cc-table-wrap">
          <table className="ms-cc-table">
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col">Failed logins</th>
                <th scope="col">Denied audits</th>
                <th scope="col">Grants</th>
                <th scope="col">Break-glass</th>
                <th scope="col">Incidents opened</th>
              </tr>
            </thead>
            <tbody>
              {(trends?.byDay ?? []).map((d) => (
                <tr key={d.day}>
                  <td>{d.day}</td>
                  <td>{d.failedAuthAttempts}</td>
                  <td>{d.auditDenials}</td>
                  <td>{d.grantEvents}</td>
                  <td>{d.breakGlassEvents}</td>
                  <td>{d.incidentsOpened}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      </PlatformDeskCategory>

      <PlatformDeskDisclosure summary="Denied audit prefixes">
        <section className="ms-an-card" aria-labelledby="sec-prefix-heading">
          <header className="ms-an-card-head">
            <h2 id="sec-prefix-heading">Denied audit prefixes</h2>
          </header>
          {(trends?.deniedByActionPrefix.length ?? 0) === 0 ? (
            <p className="ms-an-empty">No denied audit rows in this window.</p>
          ) : (
            <table className="ms-cc-table">
              <thead>
                <tr>
                  <th scope="col">Prefix</th>
                  <th scope="col">Count</th>
                </tr>
              </thead>
              <tbody>
                {(trends?.deniedByActionPrefix ?? []).map((p) => (
                  <tr key={p.prefix}>
                    <td>
                      <code>{p.prefix}</code>
                    </td>
                    <td>{p.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {trends?.generatedAt ? (
            <p className="ms-cc-freshness">
              Generated <time dateTime={trends.generatedAt}>{trends.generatedAt}</time>
            </p>
          ) : null}
        </section>
      </PlatformDeskDisclosure>
    </div>
  );
}
