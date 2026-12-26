'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button } from '@myskolos/ui';
import { ccGet } from '@/lib/platform-cc-api';
import { MaintenanceWindowsPanel } from '../maintenance-windows-panel';
import {
  PlatformDeskCallout,
  PlatformSection,
  PlatformTableRegion,
} from '../../platform-desk';
import { PlatformMetricCard, PlatformMetricGrid } from '../../platform-layout';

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
    return <p className="ms-ov-quiet">Loading operations health…</p>;
  }

  return (
    <div className="ms-plat-panel-stack ms-ops-health-page">
      {error ? (
        <Alert tone="error">
          <strong>Error</strong>
          <p>{error}</p>
        </Alert>
      ) : null}

      {health ? (
        <PlatformDeskCallout className="ms-plat-callout--scope">{health.scopeNote}</PlatformDeskCallout>
      ) : null}

      <PlatformSection
        className="ms-plat-section--after-callout"
        id="ops-summary-heading"
        title="Summary"
        description="Local Target A probes — not Contabo or GA readiness."
        actions={
          <div className="ms-plat-section-toolbar">
            {health ? (
              <p className="ms-cc-freshness">
                Generated {new Date(health.generatedAt).toLocaleString()}
              </p>
            ) : null}
            <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
              {loading ? 'Refreshing…' : 'Refresh'}
            </Button>
          </div>
        }
      >
        <PlatformMetricGrid>
          <PlatformMetricCard
            label="Control DB"
            value={health?.controlPlane.reachable ? 'Reachable' : 'Unreachable'}
            textValue
          />
          <PlatformMetricCard
            label="School DBs"
            value={`${health?.databases.reachable ?? 0}/${health?.databases.tenantsScanned ?? 0}`}
            note="reachable"
            textValue
          />
          <PlatformMetricCard
            label="Private files"
            value={health?.storage.reachable ? 'Reachable' : 'Unreachable'}
            textValue
          />
          <PlatformMetricCard
            label="Worker heartbeat"
            value={health?.workers.heartbeat.state ?? '—'}
            note={
              health?.workers.heartbeat.ageSeconds != null
                ? `${health.workers.heartbeat.ageSeconds}s ago`
                : undefined
            }
            textValue
          />
          <PlatformMetricCard
            label="Open incidents"
            value={String(health?.incidents.open ?? 0)}
            note={`${health?.incidents.closed ?? 0} closed`}
            textValue
          />
        </PlatformMetricGrid>
      </PlatformSection>

      <PlatformSection
        className="ms-plat-section--nested"
        id="ops-db-heading"
        title="Sampled school databases"
        description="SELECT 1 only. No school rows are read."
      >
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

      <PlatformSection
        className="ms-plat-section--nested"
        id="ops-workers-heading"
        title="Worker receipts (24h)"
      >
        <PlatformMetricGrid>
          <PlatformMetricCard
            label="Applied"
            value={String(health?.workers.receipts24h.applied ?? 0)}
          />
          <PlatformMetricCard
            label="Duplicate"
            value={String(health?.workers.receipts24h.duplicate ?? 0)}
          />
          <PlatformMetricCard
            label="Failed"
            value={String(health?.workers.receipts24h.failed ?? 0)}
          />
          <PlatformMetricCard label="Total" value={String(health?.workers.receipts24h.total ?? 0)} />
        </PlatformMetricGrid>
      </PlatformSection>

      <PlatformSection
        className="ms-plat-section--nested"
        id="ops-trends-heading"
        title="Failure counts (7 days)"
      >
        <PlatformDeskCallout>
          From <code>worker_job_receipts</code> and failed/denied <code>audit_events</code>. Not an
          APM product.
        </PlatformDeskCallout>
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