'use client';
import { PlatformSection, PlatformTableRegion } from '../../platform-desk';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button } from '@myskolos/ui';
import { ccGet } from '@/lib/platform-cc-api';
import { MaintenanceWindowsPanel } from '../maintenance-windows-panel';

type Health = {
  generatedAt: string;
  scopeNote: string;
  controlPlane: { reachable: boolean };
  databases: {
    tenantsScanned: number;
    reachable: number;
    unreachable: number;
    samples: Array<{ tenantId: string; slug: string; reachable: boolean }>;
  };
  storage: { kind: string; rootConfigured: boolean; reachable: boolean };
  workers: {
    heartbeat: { state: string; ageSeconds: number | null };
    receipts24h: { applied: number; duplicate: number; failed: number; total: number };
  };
  incidents: { open: number; closed: number };
  errorTrends: Array<{ day: string; workerFailed: number; auditFailed: number }>;
  maintenance: Array<{
    id: string;
    title: string;
    status: string;
    startsAt: string;
    endsAt: string;
  }>;
};

export function OperationsHealthPanel() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await ccGet<{ health: Health }>('/operations/health');
      setHealth(data.health);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load operations health');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !health) {
    return <p className="ms-cc-freshness">Loading operations health…</p>;
  }

  return (
    <div className="ms-ops-health-panel">
      {error ? (
        <Alert tone="error">
          <strong>Error</strong>
          <p>{error}</p>
        </Alert>
      ) : null}
      {health ? <p className="ms-desk-note">{health.scopeNote}</p> : null}

      <PlatformSection id="ops-summary-heading" title="Summary" actions={
          health ? (
            <p className="ms-cc-freshness">{new Date(health.generatedAt).toLocaleString()}</p>
          ) : null
        }>
        <dl className="ms-desk-profile-grid">
          <div className="ms-desk-metric">
            <dt>Control DB</dt>
            <dd>{health?.controlPlane.reachable ? 'Reachable' : 'Unreachable'}</dd>
          </div>
          <div className="ms-desk-metric">
            <dt>School DBs</dt>
            <dd>
              {health?.databases.reachable ?? 0}/{health?.databases.tenantsScanned ?? 0} reachable
            </dd>
          </div>
          <div className="ms-desk-metric">
            <dt>Private files</dt>
            <dd>{health?.storage.reachable ? 'Reachable' : 'Unreachable'}</dd>
          </div>
          <div className="ms-desk-metric">
            <dt>Worker heartbeat</dt>
            <dd>
              {health?.workers.heartbeat.state}
              {health?.workers.heartbeat.ageSeconds != null
                ? ` (${health.workers.heartbeat.ageSeconds}s)`
                : ''}
            </dd>
          </div>
          <div className="ms-desk-metric">
            <dt>Open incidents</dt>
            <dd>{health?.incidents.open ?? 0}</dd>
          </div>
        </dl>
        <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
          Refresh
        </Button>
      </PlatformSection>

      <PlatformSection id="ops-db-heading" title="Sampled school databases">
        <p className="ms-desk-note">SELECT 1 only. No school rows are read.</p>
        <PlatformTableRegion>
        <table className="ms-plat-table">
          <thead>
            <tr>
              <th scope="col">School</th>
              <th scope="col">Reachable</th>
            </tr>
          </thead>
          <tbody>
            {(health?.databases.samples ?? []).map((s) => (
              <tr key={s.tenantId}>
                <td>
                  <code>{s.slug}</code>
                </td>
                <td>{s.reachable ? 'Yes' : 'No'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </PlatformTableRegion>
</PlatformSection>

      <PlatformSection id="ops-workers-heading" title="Worker receipts (24h)">
        <p>
          Applied {health?.workers.receipts24h.applied ?? 0} · duplicate{' '}
          {health?.workers.receipts24h.duplicate ?? 0} · failed {health?.workers.receipts24h.failed ?? 0}{' '}
          · total {health?.workers.receipts24h.total ?? 0}
        </p>
      </PlatformSection>

      <PlatformSection id="ops-trends-heading" title="Failure counts (7 days)">
        <p className="ms-desk-note">
          From <code>worker_job_receipts</code> and failed/denied <code>audit_events</code>. Not an
          APM product.
        </p>
        <PlatformTableRegion>
        <table className="ms-plat-table">
          <thead>
            <tr>
              <th scope="col">Day (UTC)</th>
              <th scope="col">Worker failed</th>
              <th scope="col">Audit failed/denied</th>
            </tr>
          </thead>
          <tbody>
            {(health?.errorTrends ?? []).map((d) => (
              <tr key={d.day}>
                <td>{d.day}</td>
                <td>{d.workerFailed}</td>
                <td>{d.auditFailed}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </PlatformTableRegion>
</PlatformSection>

      <MaintenanceWindowsPanel
        className="ms-plat-section--nested"
        hint="Same store as Operations — schedule operator-facing announcements, not deploy controls."
      />
    </div>
  );
}