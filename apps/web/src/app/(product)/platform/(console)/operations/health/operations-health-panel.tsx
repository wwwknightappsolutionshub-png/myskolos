'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, TextField, SelectMenu } from '@myskolos/ui';
import { ccGet, ccPost } from '@/lib/platform-cc-api';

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

  async function onMaintenance(fd: FormData) {
    setError(null);
    try {
      await ccPost('/operations/maintenance', {
        title: fd.get('title'),
        summary: fd.get('summary'),
        status: fd.get('status'),
        startsAt: fd.get('startsAt'),
        endsAt: fd.get('endsAt'),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    }
  }

  if (loading && !health) {
    return <p className="ms-cc-freshness">Loading operations health…</p>;
  }

  return (
    <div className="ms-ops-health-panel">
      {error ? (
        <Alert tone="danger">
          <strong>Error</strong>
          <p>{error}</p>
        </Alert>
      ) : null}
      {health ? <p className="ms-desk-note">{health.scopeNote}</p> : null}

      <section className="ms-an-card" aria-labelledby="ops-summary-heading">
        <header className="ms-an-card-head">
          <h2 id="ops-summary-heading">Summary</h2>
          {health ? (
            <p className="ms-cc-freshness">{new Date(health.generatedAt).toLocaleString()}</p>
          ) : null}
        </header>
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
      </section>

      <section className="ms-an-card ms-an-card--wide" aria-labelledby="ops-db-heading">
        <header className="ms-an-card-head">
          <h2 id="ops-db-heading">Sampled school databases</h2>
        </header>
        <p className="ms-desk-note">SELECT 1 only. No school rows are read.</p>
        <table className="ms-cc-table">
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
      </section>

      <section className="ms-an-card" aria-labelledby="ops-workers-heading">
        <header className="ms-an-card-head">
          <h2 id="ops-workers-heading">Worker receipts (24h)</h2>
        </header>
        <p>
          Applied {health?.workers.receipts24h.applied ?? 0} · duplicate{' '}
          {health?.workers.receipts24h.duplicate ?? 0} · failed {health?.workers.receipts24h.failed ?? 0}{' '}
          · total {health?.workers.receipts24h.total ?? 0}
        </p>
      </section>

      <section className="ms-an-card ms-an-card--wide" aria-labelledby="ops-trends-heading">
        <header className="ms-an-card-head">
          <h2 id="ops-trends-heading">Failure counts (7 days)</h2>
        </header>
        <p className="ms-desk-note">
          From <code>worker_job_receipts</code> and failed/denied <code>audit_events</code>. Not an
          APM product.
        </p>
        <table className="ms-cc-table">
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
      </section>

      <section className="ms-an-card ms-an-card--wide" aria-labelledby="ops-maint-heading">
        <header className="ms-an-card-head">
          <h2 id="ops-maint-heading">Maintenance windows</h2>
        </header>
        <table className="ms-cc-table">
          <thead>
            <tr>
              <th scope="col">Title</th>
              <th scope="col">Status</th>
              <th scope="col">Starts</th>
              <th scope="col">Ends</th>
            </tr>
          </thead>
          <tbody>
            {(health?.maintenance ?? []).map((w) => (
              <tr key={w.id}>
                <td>{w.title}</td>
                <td>{w.status}</td>
                <td>{new Date(w.startsAt).toLocaleString()}</td>
                <td>{new Date(w.endsAt).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <form
          className="ms-hostel-stack"
          onSubmit={(e) => {
            e.preventDefault();
            void onMaintenance(new FormData(e.currentTarget));
          }}
        >
          <TextField name="title" label="Title" required />
          <TextField name="summary" label="Summary" />
          <TextField name="startsAt" label="Starts (ISO)" required placeholder="2026-12-04T01:00:00.000Z" />
          <TextField name="endsAt" label="Ends (ISO)" required placeholder="2026-12-04T03:00:00.000Z" />
          <label className="ms-field">
            <span>Status</span>
            <SelectMenu name="status" defaultValue="scheduled" className="ms-input" options={[{ value: "scheduled", label: "Scheduled" }, { value: "active", label: "Active" }, { value: "completed", label: "Completed" }, { value: "cancelled", label: "Cancelled" }]} />
          </label>
          <Button type="submit">Save window</Button>
        </form>
      </section>
    </div>
  );
}