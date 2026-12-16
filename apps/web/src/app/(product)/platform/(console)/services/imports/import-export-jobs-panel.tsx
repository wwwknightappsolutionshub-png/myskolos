'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, TextField } from '@myskolos/ui';
import { ccGet } from '@/lib/platform-cc-api';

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
    return <p className="ms-cc-freshness">Loading import job monitor…</p>;
  }

  const fleet = monitor?.fleet;
  const byStatus = fleet ? Object.entries(fleet.byStatus).sort((a, b) => b[1] - a[1]) : [];

  return (
    <div className="ms-import-jobs-panel">
      {error ? (
        <Alert tone="danger">
          <strong>Error</strong>
          <p>{error}</p>
        </Alert>
      ) : null}

      {monitor?.exportJobs.implemented === false ? (
        <p className="ms-desk-note">
          <strong>Export jobs:</strong> {monitor.exportJobs.note}
        </p>
      ) : null}

      <section className="ms-an-card ms-an-card--wide" aria-labelledby="import-fleet-heading">
        <header className="ms-an-card-head">
          <h2 id="import-fleet-heading">Fleet summary</h2>
          {monitor ? (
            <p className="ms-cc-freshness">
              Generated {new Date(monitor.generatedAt).toLocaleString()}
            </p>
          ) : null}
        </header>
        {fleet ? (
          <dl className="ms-cc-kv-grid">
            <div>
              <dt>Schools scanned</dt>
              <dd>{fleet.tenantsScanned}</dd>
            </div>
            <div>
              <dt>Unreachable DBs</dt>
              <dd>{fleet.tenantsUnreachable}</dd>
            </div>
            <div>
              <dt>Import jobs (total)</dt>
              <dd>{fleet.importJobsTotal}</dd>
            </div>
          </dl>
        ) : null}
        {byStatus.length ? (
          <table className="ms-cc-table">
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
        ) : (
          <p className="ms-cc-freshness">No import jobs in scanned schools.</p>
        )}
      </section>

      <section className="ms-an-card" aria-labelledby="import-filter-heading">
        <header className="ms-an-card-head">
          <h2 id="import-filter-heading">Filter schools</h2>
        </header>
        <form
          className="ms-hostel-stack"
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
      </section>

      <section className="ms-an-card ms-an-card--wide" aria-labelledby="import-recent-heading">
        <header className="ms-an-card-head">
          <h2 id="import-recent-heading">Recent import jobs</h2>
        </header>
        <p className="ms-desk-note">
          Job identifiers and row counts only — no imported pupil rows or file contents.
        </p>
        <table className="ms-cc-table">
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
      </section>

      <section className="ms-an-card ms-an-card--wide" aria-labelledby="import-tenant-heading">
        <header className="ms-an-card-head">
          <h2 id="import-tenant-heading">Per school</h2>
        </header>
        <table className="ms-cc-table">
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
                  <span className="ms-cc-freshness"> · {t.displayName}</span>
                </td>
                <td>{t.importJobCount}</td>
                <td>{t.latestStatus ?? '—'}</td>
                <td>{t.reachable ? 'Yes' : 'No'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}