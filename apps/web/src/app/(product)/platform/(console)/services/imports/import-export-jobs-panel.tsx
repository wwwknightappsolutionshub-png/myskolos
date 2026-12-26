'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, TextField } from '@myskolos/ui';
import { ccGet } from '@/lib/platform-cc-api';
import { PlatformDeskCallout, PlatformSection, PlatformTableRegion } from '../../platform-desk';
import { PlatformMetricCard, PlatformMetricGrid } from '../../platform-layout';

type Monitor = {
  generatedAt: string;
  exportJobs: { implemented: boolean; code: string; note: string };
  fleet: {
    tenantsScanned: number;
    tenantsUnreachable: number;
    importJobsTotal: number;
    byStatus: Record<string, number>;
    byEntityType: Record<string, number>;
  };
  tenantSummaries: Array<{
    tenantId: string;
    slug: string;
    displayName: string;
    reachable: boolean;
    importJobCount: number;
    latestStatus: string | null;
    latestUpdatedAt: string | null;
  }>;
  recentImports: Array<{
    id: string;
    tenantSlug: string;
    importNumber: string;
    entityType: string;
    status: string;
    rowCount: number;
    validCount: number;
    invalidCount: number;
    createdCount: number;
    updatedAt: string;
  }>;
};

export function ImportExportJobsPanel() {
  const [monitor, setMonitor] = useState<Monitor | null>(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (search?: string) => {
    setLoading(true);
    setError(null);
    try {
      const path =
        search && search.trim()
          ? `/jobs/import-export?q=${encodeURIComponent(search.trim())}`
          : '/jobs/import-export';
      const data = await ccGet<{ monitor: Monitor }>(path);
      setMonitor(data.monitor);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load job monitor');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !monitor) {
    return <p className="ms-ov-quiet">Loading import job monitor…</p>;
  }

  const fleet = monitor?.fleet;
  const byStatus = fleet ? Object.entries(fleet.byStatus).sort((a, b) => b[1] - a[1]) : [];
  const generatedLabel = monitor
    ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(monitor.generatedAt),
      )
    : null;

  return (
    <div className="ms-import-jobs-panel ms-plat-panel-stack">
      {error ? (
        <Alert tone="error">
          <strong>Error</strong>
          <p>{error}</p>
        </Alert>
      ) : null}

      {monitor?.exportJobs.implemented === false ? (
        <PlatformDeskCallout>
          <strong>Export jobs:</strong> {monitor.exportJobs.note}
        </PlatformDeskCallout>
      ) : null}

      <PlatformSection
        id="import-fleet-heading"
        title="Fleet summary"
        description="Aggregates across scanned school databases — metadata and counts only."
        actions={
          <Button type="button" variant="secondary" disabled={loading} onClick={() => void load(q)}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </Button>
        }
      >
        {generatedLabel ? (
          <p className="ms-import-jobs-asof">Snapshot {generatedLabel}</p>
        ) : null}
        {fleet ? (
          <PlatformMetricGrid>
            <PlatformMetricCard label="Schools scanned" value={fleet.tenantsScanned} />
            <PlatformMetricCard label="Unreachable DBs" value={fleet.tenantsUnreachable} />
            <PlatformMetricCard label="Import jobs (total)" value={fleet.importJobsTotal} />
          </PlatformMetricGrid>
        ) : null}
        {byStatus.length > 0 ? (
          <PlatformTableRegion className="ms-import-status-table">
            <table className="ms-plat-table">
              <thead>
                <tr>
                  <th scope="col">Status</th>
                  <th scope="col">Count</th>
                </tr>
              </thead>
              <tbody>
                {byStatus.map(([status, count]) => (
                  <tr key={status}>
                    <td>{status}</td>
                    <td>{count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </PlatformTableRegion>
        ) : (
          <p className="ms-empty ms-flags-empty">No import jobs in scanned schools.</p>
        )}
      </PlatformSection>

      <PlatformSection
        id="import-filter-heading"
        title="Filter schools"
        description="Narrows the per-school table and recent job list."
      >
        <form
          className="ms-plat-inline-filter"
          onSubmit={(e) => {
            e.preventDefault();
            void load(q);
          }}
        >
          <TextField
            name="q"
            label="Slug or display name contains"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <Button type="submit" disabled={loading}>
            Apply filter
          </Button>
        </form>
      </PlatformSection>

      <PlatformSection
        id="import-recent-heading"
        title="Recent import jobs"
        description="Job identifiers and row counts only — no imported pupil rows or file contents."
      >
        {(monitor?.recentImports ?? []).length === 0 ? (
          <p className="ms-empty ms-flags-empty">No import jobs match this filter.</p>
        ) : (
          <PlatformTableRegion>
            <table className="ms-plat-table">
              <thead>
                <tr>
                  <th scope="col">School</th>
                  <th scope="col">Number</th>
                  <th scope="col">Entity</th>
                  <th scope="col">Status</th>
                  <th scope="col">Rows</th>
                  <th scope="col">Updated</th>
                </tr>
              </thead>
              <tbody>
                {(monitor?.recentImports ?? []).map((j) => (
                  <tr key={`${j.tenantSlug}-${j.id}`}>
                    <td>
                      <code>{j.tenantSlug}</code>
                    </td>
                    <td>{j.importNumber}</td>
                    <td>{j.entityType}</td>
                    <td>{j.status}</td>
                    <td>
                      {j.validCount}/{j.rowCount} valid
                      {j.invalidCount ? ` · ${j.invalidCount} invalid` : ''}
                    </td>
                    <td>{new Date(j.updatedAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </PlatformTableRegion>
        )}
      </PlatformSection>

      <PlatformSection id="import-tenant-heading" title="Per school" description="Rollup per tenant in this snapshot.">
        {(monitor?.tenantSummaries ?? []).length === 0 ? (
          <p className="ms-empty ms-flags-empty">No schools in this snapshot.</p>
        ) : (
          <PlatformTableRegion>
            <table className="ms-plat-table">
              <thead>
                <tr>
                  <th scope="col">School</th>
                  <th scope="col">Jobs</th>
                  <th scope="col">Latest status</th>
                  <th scope="col">Reachable</th>
                </tr>
              </thead>
              <tbody>
                {(monitor?.tenantSummaries ?? []).map((t) => (
                  <tr key={t.tenantId}>
                    <td>
                      <code>{t.slug}</code>
                      <span className="ms-webhooks-ep-label"> · {t.displayName}</span>
                    </td>
                    <td>{t.importJobCount}</td>
                    <td>{t.latestStatus ?? '—'}</td>
                    <td>{t.reachable ? 'Yes' : 'No'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </PlatformTableRegion>
        )}
      </PlatformSection>
    </div>
  );
}