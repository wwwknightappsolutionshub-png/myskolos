'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, TextField } from '@myskolos/ui';
import { ccGet } from '@/lib/platform-cc-api';

type EventRow = {
  id: string;
  actorType: string;
  actorId: string | null;
  tenantId: string | null;
  action: string;
  outcome: string;
  correlationId: string | null;
  meta: Record<string, unknown>;
  createdAt: string;
};

type History = {
  generatedAt: string;
  total: number;
  offset: number;
  limit: number;
  events: EventRow[];
};

export function AdminAuditHistoryPanel() {
  const [actionPrefix, setActionPrefix] = useState('platform.');
  const [outcome, setOutcome] = useState('');
  const [tenantId, setTenantId] = useState('');
  const [actorId, setActorId] = useState('');
  const [history, setHistory] = useState<History | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [offset, setOffset] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const limit = 25;

  const load = useCallback(
    async (nextOffset: number) => {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams();
      params.set('limit', String(limit));
      params.set('offset', String(nextOffset));
      if (actionPrefix.trim()) params.set('actionPrefix', actionPrefix.trim());
      if (outcome.trim()) params.set('outcome', outcome.trim());
      if (tenantId.trim()) params.set('tenantId', tenantId.trim());
      if (actorId.trim()) params.set('actorId', actorId.trim());
      try {
        const data = await ccGet<{ history: History }>(`/audit/history?${params.toString()}`);
        setHistory(data.history);
        setOffset(nextOffset);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load audit history');
      } finally {
        setLoading(false);
      }
    },
    [actionPrefix, outcome, tenantId, actorId],
  );

  useEffect(() => {
    void load(0);
  }, [load]);

  const csvHref = (() => {
    const params = new URLSearchParams();
    params.set('limit', '200');
    if (actionPrefix.trim()) params.set('actionPrefix', actionPrefix.trim());
    if (outcome.trim()) params.set('outcome', outcome.trim());
    if (tenantId.trim()) params.set('tenantId', tenantId.trim());
    if (actorId.trim()) params.set('actorId', actorId.trim());
    return `/api/v1/platform/cc/audit/history.csv?${params.toString()}`;
  })();

  const total = history?.total ?? 0;
  const pageStart = total === 0 ? 0 : offset + 1;
  const pageEnd = Math.min(offset + limit, total);

  return (
    <div className="ms-admin-audit-panel">
      {error ? (
        <Alert tone="danger">
          <strong>Error</strong>
          <p>{error}</p>
        </Alert>
      ) : null}

      <section className="ms-an-card" aria-labelledby="audit-filters-heading">
        <header className="ms-an-card-head">
          <h2 id="audit-filters-heading">Filters</h2>
        </header>
        <form
          className="ms-hostel-stack"
          onSubmit={(e) => {
            e.preventDefault();
            void load(0);
          }}
        >
          <TextField
            name="actionPrefix"
            label="Action prefix"
            value={actionPrefix}
            onChange={(e) => setActionPrefix(e.target.value)}
            hint="Example: platform. or support_grant"
          />
          <TextField
            name="outcome"
            label="Outcome (exact)"
            value={outcome}
            onChange={(e) => setOutcome(e.target.value)}
          />
          <TextField
            name="tenantId"
            label="Tenant ID"
            value={tenantId}
            onChange={(e) => setTenantId(e.target.value)}
          />
          <TextField
            name="actorId"
            label="Actor ID"
            value={actorId}
            onChange={(e) => setActorId(e.target.value)}
          />
          <Button type="submit" disabled={loading}>
            Apply
          </Button>
        </form>
      </section>

      <section className="ms-an-card ms-an-card--wide" aria-labelledby="audit-rows-heading">
        <header className="ms-an-card-head">
          <h2 id="audit-rows-heading">Events</h2>
          {history ? (
            <p className="ms-cc-freshness">
              {pageStart}–{pageEnd} of {total} · generated{' '}
              {new Date(history.generatedAt).toLocaleString()}
            </p>
          ) : null}
        </header>
        <p className="ms-desk-note">
          Meta keys matching secret, token, password, hash, cookie, authorization, sealed, or key
          are replaced with <code>[redacted]</code>. CSV omits meta.
        </p>
        <p>
          <a className="ms-cc-page-btn" href={csvHref}>
            Download CSV (current filters, up to 200)
          </a>
        </p>
        {loading && !history ? <p className="ms-cc-freshness">Loading audit history…</p> : null}
        <table className="ms-cc-table">
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Action</th>
              <th scope="col">Outcome</th>
              <th scope="col">Actor</th>
              <th scope="col">Tenant</th>
              <th scope="col">Detail</th>
            </tr>
          </thead>
          <tbody>
            {(history?.events ?? []).map((e) => (
              <tr key={e.id}>
                <td>
                  <time dateTime={e.createdAt}>{new Date(e.createdAt).toLocaleString()}</time>
                </td>
                <td>
                  <code>{e.action}</code>
                </td>
                <td>{e.outcome}</td>
                <td>
                  <code>{e.actorId ? e.actorId.slice(0, 8) : '—'}</code>
                </td>
                <td>
                  <code>{e.tenantId ? e.tenantId.slice(0, 8) : '—'}</code>
                </td>
                <td>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setOpenId(openId === e.id ? null : e.id)}
                  >
                    {openId === e.id ? 'Hide' : 'Meta'}
                  </Button>
                  {openId === e.id ? (
                    <pre className="ms-cc-freshness">{JSON.stringify(e.meta, null, 2)}</pre>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <nav className="ms-desk-pager" aria-label="Audit history pagination">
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