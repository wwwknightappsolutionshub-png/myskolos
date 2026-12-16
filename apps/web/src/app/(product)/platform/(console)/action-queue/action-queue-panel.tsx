'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button } from '@myskolos/ui';
import { ccGet } from '@/lib/platform-cc-api';

type Item = {
  id: string;
  kind: string;
  severity: string;
  title: string;
  status: string;
  owner: string | null;
  openedAt: string;
  href: string;
};

type Queue = {
  generatedAt: string;
  scopeNote: string;
  counts: Record<string, number>;
  items: Item[];
};

const KIND_LABEL: Record<string, string> = {
  incident: 'Incident',
  ticket: 'Support ticket',
  grant: 'Pending grant',
  break_glass_review: 'Break-glass review',
  tenant_gate: 'School gate',
};

export function ActionQueuePanel() {
  const [queue, setQueue] = useState<Queue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await ccGet<{ queue: Queue }>('/overview/action-queue?limit=100');
      setQueue(data.queue);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the action queue');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !queue) {
    return <p className="ms-cc-freshness">Loading action queue…</p>;
  }

  const counts = queue?.counts ?? {};

  return (
    <div className="ms-action-queue-panel">
      {error ? (
        <Alert tone="danger">
          <strong>Error</strong>
          <p>{error}</p>
        </Alert>
      ) : null}
      {queue ? <p className="ms-desk-note">{queue.scopeNote}</p> : null}
      <p className="ms-cc-page-actions">
        <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </Button>
        <a className="ms-cc-page-btn" href="/api/v1/platform/cc/overview/action-queue.csv?limit=200">
          Download CSV
        </a>
      </p>

      <section className="ms-an-kpis" aria-label="Open work by kind">
        {Object.entries(KIND_LABEL).map(([kind, label]) => (
          <article className="ms-an-kpi" key={kind}>
            <span className="ms-an-kpi-label">{label}</span>
            <strong className="ms-an-kpi-value">{counts[kind] ?? 0}</strong>
          </article>
        ))}
      </section>

      <section className="ms-an-card ms-an-card--wide" aria-labelledby="queue-heading">
        <header className="ms-an-card-head">
          <h2 id="queue-heading">Open items</h2>
          <p>Highest severity first</p>
        </header>
        {(queue?.items.length ?? 0) === 0 ? (
          <p className="ms-an-empty">Nothing open in these control-plane queues.</p>
        ) : (
          <div className="ms-cc-table-wrap">
            <table className="ms-cc-table">
              <thead>
                <tr>
                  <th scope="col">Severity</th>
                  <th scope="col">Kind</th>
                  <th scope="col">Item</th>
                  <th scope="col">Status</th>
                  <th scope="col">Owner</th>
                  <th scope="col">Opened</th>
                </tr>
              </thead>
              <tbody>
                {(queue?.items ?? []).map((item) => (
                  <tr key={`${item.kind}-${item.id}`}>
                    <td>{item.severity}</td>
                    <td>{KIND_LABEL[item.kind] ?? item.kind}</td>
                    <td>
                      <a href={item.href}>{item.title}</a>
                    </td>
                    <td>{item.status}</td>
                    <td>{item.owner ?? '—'}</td>
                    <td>
                      <time dateTime={item.openedAt}>{item.openedAt}</time>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {queue?.generatedAt ? (
          <p className="ms-cc-freshness">
            Generated <time dateTime={queue.generatedAt}>{queue.generatedAt}</time>
          </p>
        ) : null}
      </section>
    </div>
  );
}
