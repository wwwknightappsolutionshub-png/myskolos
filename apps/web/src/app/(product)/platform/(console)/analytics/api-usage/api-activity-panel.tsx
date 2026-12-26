'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button } from '@myskolos/ui';
import { ccGet } from '@/lib/platform-cc-api';
import { PlatformDeskCallout, PlatformDeskCategory, PlatformDeskDisclosure, PlatformSection, PlatformTableRegion } from '../../platform-desk';

type Trends = {
  generatedAt: string;
  scopeNote: string;
  days: number;
  byDay: Array<{
    day: string;
    auditEvents: number;
    platformSessions: number;
    workerReceipts: number;
    webhookDeliveries: number;
  }>;
  byAuditPrefix: Array<{ prefix: string; count: number }>;
  byWorkerJobType: Array<{ jobType: string; count: number }>;
};

export function ApiActivityPanel() {
  const [trends, setTrends] = useState<Trends | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await ccGet<{ trends: Trends }>('/analytics/api-activity?days=7');
      setTrends(data.trends);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load API activity');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !trends) {
    return <p className="ms-cc-freshness">Loading API activity…</p>;
  }

  const dayTotal = trends?.byDay.reduce(
    (s, d) => s + d.auditEvents + d.platformSessions + d.workerReceipts + d.webhookDeliveries,
    0,
  );

  return (
    <div className="ms-api-activity-panel ms-plat-desk-stack">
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
      </p>

      <PlatformDeskCategory
        title="Daily activity (UTC)"
        description={`Seven-day control-plane counts${dayTotal != null ? ` · ${dayTotal} signals in window` : ''}`}
      >
        <PlatformTableRegion>
        <table className="ms-plat-table">
              <thead>
                <tr>
                  <th scope="col">Day</th>
                  <th scope="col">Audit events</th>
                  <th scope="col">Platform sessions</th>
                  <th scope="col">Worker receipts</th>
                  <th scope="col">Webhook deliveries</th>
                </tr>
              </thead>
              <tbody>
                {(trends?.byDay ?? []).map((d) => (
                  <tr key={d.day}>
                    <td>{d.day}</td>
                    <td>{d.auditEvents}</td>
                    <td>{d.platformSessions}</td>
                    <td>{d.workerReceipts}</td>
                    <td>{d.webhookDeliveries}</td>
                  </tr>
                ))}
              </tbody>
            </table>
        </PlatformTableRegion>
{trends?.generatedAt ? (
            <p className="ms-cc-freshness">
              Generated <time dateTime={trends.generatedAt}>{trends.generatedAt}</time>
            </p>
          ) : null}
      </PlatformDeskCategory>

      <PlatformDeskDisclosure summary="Audit action prefixes">
        <PlatformSection id="api-prefix-heading" title="Audit action prefixes">
          <PlatformTableRegion>
        <table className="ms-plat-table">
            <thead>
              <tr>
                <th scope="col">Prefix</th>
                <th scope="col">Count</th>
              </tr>
            </thead>
            <tbody>
              {(trends?.byAuditPrefix ?? []).map((p) => (
                <tr key={p.prefix}>
                  <td>
                    <code>{p.prefix}</code>
                  </td>
                  <td>{p.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </PlatformTableRegion>
</PlatformSection>
      </PlatformDeskDisclosure>

      <PlatformDeskDisclosure summary="Worker job types">
        <PlatformSection id="api-jobs-heading" title="Worker job types">
          <PlatformTableRegion>
        <table className="ms-plat-table">
            <thead>
              <tr>
                <th scope="col">Type</th>
                <th scope="col">Count</th>
              </tr>
            </thead>
            <tbody>
              {(trends?.byWorkerJobType ?? []).map((p) => (
                <tr key={p.jobType}>
                  <td>
                    <code>{p.jobType}</code>
                  </td>
                  <td>{p.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </PlatformTableRegion>
</PlatformSection>
      </PlatformDeskDisclosure>
    </div>
  );
}