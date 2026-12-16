'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, TextField } from '@myskolos/ui';
import { ccGet } from '@/lib/platform-cc-api';

type History = {
  generatedAt: string;
  scopeNote: string;
  total: number;
  offset: number;
  limit: number;
  currentEntries: Array<{ key: string; valuePublic: string; description: string; updatedAt: string }>;
  events: Array<{
    id: string;
    action: string;
    outcome: string;
    actorEmail: string | null;
    meta: Record<string, unknown>;
    createdAt: string;
  }>;
};

export function ConfigHistoryPanel() {
  const [key, setKey] = useState('');
  const [history, setHistory] = useState<History | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [offset, setOffset] = useState(0);
  const limit = 25;

  const load = useCallback(
    async (nextOffset: number) => {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams();
      params.set('limit', String(limit));
      params.set('offset', String(nextOffset));
      if (key.trim()) params.set('key', key.trim());
      try {
        const data = await ccGet<{ history: History }>(`/config/history?${params}`);
        setHistory(data.history);
        setOffset(nextOffset);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load config history');
      } finally {
        setLoading(false);
      }
    },
    [key],
  );

  useEffect(() => {
    void load(0);
  }, [load]);

  const csvHref = (() => {
    const params = new URLSearchParams();
    params.set('limit', '200');
    if (key.trim()) params.set('key', key.trim());
    return `/api/v1/platform/cc/config/history.csv?${params}`;
  })();

  const total = history?.total ?? 0;

  if (loading && !history) {
    return <p className="ms-cc-freshness">Loading configuration history…</p>;
  }

  return (
    <div className="ms-config-history-panel">
      {error ? (
        <Alert tone="danger">
          <strong>Error</strong>
          <p>{error}</p>
        </Alert>
      ) : null}
      {history ? <p className="ms-desk-note">{history.scopeNote}</p> : null}

      <section className="ms-an-card" aria-labelledby="cfg-filter-heading">
        <header className="ms-an-card-head">
          <h2 id="cfg-filter-heading">Filter</h2>
        </header>
        <form
          className="ms-hostel-stack"
          onSubmit={(e) => {
            e.preventDefault();
            void load(0);
          }}
        >
          <TextField
            name="key"
            label="Config key (optional)"
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
          <Button type="submit" disabled={loading}>
            Apply
          </Button>
        </form>
      </section>

      <p>
        <a className="ms-cc-page-btn" href={csvHref}>
          Download CSV (keys and actors only)
        </a>
      </p>

      <section className="ms-an-card ms-an-card--wide" aria-labelledby="cfg-current-heading">
        <header className="ms-an-card-head">
          <h2 id="cfg-current-heading">Current public entries</h2>
        </header>
        <table className="ms-cc-table">
          <thead>
            <tr>
              <th scope="col">Key</th>
              <th scope="col">Public value</th>
              <th scope="col">Updated</th>
            </tr>
          </thead>
          <tbody>
            {(history?.currentEntries ?? []).map((e) => (
              <tr key={e.key}>
                <td>
                  <code>{e.key}</code>
                </td>
                <td>{e.valuePublic}</td>
                <td>{new Date(e.updatedAt).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="ms-an-card ms-an-card--wide" aria-labelledby="cfg-events-heading">
        <header className="ms-an-card-head">
          <h2 id="cfg-events-heading">Change events</h2>
          <p className="ms-cc-freshness">
            {history ? `${offset + 1}–${Math.min(offset + limit, total)} of ${total}` : null}
          </p>
        </header>
        <table className="ms-cc-table">
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">Action</th>
              <th scope="col">Actor</th>
              <th scope="col">Key / change</th>
            </tr>
          </thead>
          <tbody>
            {(history?.events ?? []).map((e) => (
              <tr key={e.id}>
                <td>{new Date(e.createdAt).toLocaleString()}</td>
                <td>
                  <code>{e.action}</code>
                </td>
                <td>{e.actorEmail ?? '—'}</td>
                <td>
                  {typeof e.meta.key === 'string' ? <code>{e.meta.key}</code> : null}
                  {e.meta.previousValuePublic != null || e.meta.valuePublic != null ? (
                    <span className="ms-cc-freshness">
                      {' '}
                      {String(e.meta.previousValuePublic ?? '—')} → {String(e.meta.valuePublic ?? '—')}
                    </span>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <nav className="ms-desk-pager" aria-label="Config history pagination">
          <Button
            type="button"
            variant="secondary"
            disabled={offset <= 0 || loading}
            onClick={() => void load(Math.max(0, offset - limit))}
          >
            Previous
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={offset + limit >= total || loading}
            onClick={() => void load(offset + limit)}
          >
            Next
          </Button>
        </nav>
      </section>
    </div>
  );
}