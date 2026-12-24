'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, TextField } from '@myskolos/ui';
import { ccGet } from '@/lib/platform-cc-api';
import {
  PlatformDeskCallout,
  PlatformDeskCategory,
  PlatformDeskDisclosure,
} from '../../platform-desk';

type Report = {
  generatedAt: string;
  scopeNote: string;
  total: number;
  byState: Array<{ lifecycleState: string; count: number }>;
  schools: Array<{
    id: string;
    slug: string;
    displayName: string;
    lifecycleState: string;
    primaryHost: string;
    createdAt: string;
    updatedAt: string;
  }>;
};

export function LifecycleExportPanel() {
  const [q, setQ] = useState('');
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    params.set('limit', '200');
    try {
      const data = await ccGet<{ report: Report }>(`/reports/lifecycle?${params}`);
      setReport(data.report);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load lifecycle report');
    } finally {
      setLoading(false);
    }
  }, [q]);

  useEffect(() => {
    void load();
  }, [load]);

  const csvHref = (() => {
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    params.set('limit', '2000');
    return `/api/v1/platform/cc/reports/lifecycle.csv?${params}`;
  })();

  if (loading && !report) {
    return <p className="ms-cc-freshness">Loading lifecycle export…</p>;
  }

  return (
    <div className="ms-lifecycle-export-panel ms-plat-desk-stack">
      {error ? (
        <Alert tone="error">
          <strong>Error</strong>
          <p>{error}</p>
        </Alert>
      ) : null}
      {report ? <PlatformDeskCallout>{report.scopeNote}</PlatformDeskCallout> : null}

      <PlatformDeskCategory title="Export filter" description="Slug, display name, or host — no credentials in CSV">
        <form
          className="ms-plat-form-grid"
          onSubmit={(e) => {
            e.preventDefault();
            void load();
          }}
        >
          <TextField
            name="q"
            label="Slug, name, or host"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            autoComplete="off"
          />
          <p className="ms-cc-page-actions">
            <Button type="submit" variant="secondary" disabled={loading}>
              {loading ? 'Refreshing…' : 'Apply'}
            </Button>
            <a className="ms-cc-page-btn" href={csvHref}>
              Download CSV
            </a>
          </p>
        </form>
      </PlatformDeskCategory>

      <PlatformDeskCategory
        title="Registry snapshot"
        description={`${report?.total ?? 0} school${report?.total === 1 ? '' : 's'} in this export`}
      >
        <table className="ms-cc-table">
          <thead>
            <tr>
              <th scope="col">Lifecycle</th>
              <th scope="col">Count</th>
            </tr>
          </thead>
          <tbody>
            {(report?.byState ?? []).map((row) => (
              <tr key={row.lifecycleState}>
                <td>{row.lifecycleState}</td>
                <td>{row.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </PlatformDeskCategory>

      <PlatformDeskDisclosure summary="School rows in this export">
        <section className="ms-an-card ms-an-card--wide" aria-labelledby="life-rows-heading">
          <header className="ms-an-card-head">
            <h2 id="life-rows-heading">Schools in this export</h2>
          </header>
          {(report?.schools.length ?? 0) === 0 ? (
            <p className="ms-an-empty">No matching schools.</p>
          ) : (
            <div className="ms-cc-table-wrap">
              <table className="ms-cc-table">
                <thead>
                  <tr>
                    <th scope="col">School</th>
                    <th scope="col">Lifecycle</th>
                    <th scope="col">Host</th>
                    <th scope="col">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {(report?.schools ?? []).map((s) => (
                    <tr key={s.id}>
                      <td>
                        {s.displayName} <code>{s.slug}</code>
                      </td>
                      <td>{s.lifecycleState}</td>
                      <td>{s.primaryHost}</td>
                      <td>
                        <time dateTime={s.createdAt}>{s.createdAt}</time>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {report?.generatedAt ? (
            <p className="ms-cc-freshness">
              Generated <time dateTime={report.generatedAt}>{report.generatedAt}</time>
            </p>
          ) : null}
        </section>
      </PlatformDeskDisclosure>
    </div>
  );
}