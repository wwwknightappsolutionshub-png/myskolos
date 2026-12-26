'use client';
import { PlatformDeskCallout, PlatformSection, PlatformTableRegion } from '../../platform-desk';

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
    <div className="ms-plat-panel-stack ms-admin-audit-panel">
      {error ? (
        <Alert tone="error">
          <strong>Error</strong>
          <p>{error}</p>
        </Alert>
      ) : null}

      <PlatformSection id="audit-filters-heading" title="Filters" description="Server-side query — adjust fields then apply.">
        <form
          className="ms-plat-audit-filter-form"
          onSubmit={(e) => {
            e.preventDefault();
            void load(0);
          }}
        >
          <div className="ms-plat-form-grid ms-plat-audit-filter-grid">
            <TextField
              name="actionPrefix"
              label="Action prefix"
              value={actionPrefix}
              onChange={(ev) => setActionPrefix(ev.target.value)}
              hint="Example: platform. or support_grant"
            />
            <TextField
              name="outcome"
              label="Outcome (exact)"
              value={outcome}
              onChange={(ev) => setOutcome(ev.target.value)}
            />
            <TextField
              name="tenantId"
              label="Tenant ID"
              value={tenantId}
              onChange={(ev) => setTenantId(ev.target.value)}
            />
            <TextField
              name="actorId"
              label="Actor ID"
              value={actorId}
              onChange={(ev) => setActorId(ev.target.value)}
            />
          </div>
          <div className="ms-plat-form-actions ms-plat-form-actions--compact">
            <Button type="submit" disabled={loading}>
              Apply
            </Button>
          </div>
        </form>
      </PlatformSection>

      <PlatformSection
        className="ms-plat-section--nested"
        id="audit-rows-heading"
        title="Events"
        actions={
          history ? (
            <p className="ms-cc-freshness">
              {pageStart}–{pageEnd} of {total} · generated{' '}
              {new Date(history.generatedAt).toLocaleString()}
            </p>
          ) : null
        }
      >
        <PlatformDeskCallout>
          Meta keys matching secret, token, password, hash, cookie, authorization, sealed, or key
          are replaced with <code>[redacted]</code>. CSV export omits meta.
        </PlatformDeskCallout>
        <p className="ms-plat-audit-export">
          <a className="ms-cc-page-btn" href={csvHref}>
            Download CSV (current filters, up to 200)
          </a>
        </p>
        {loading && !history ? <p className="ms-ov-quiet">Loading audit history…</p> : null}
        <PlatformTableRegion className="ms-plat-table-region--above-form">
          <table className="ms-plat-table">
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
                      <pre className="ms-plat-audit-meta">{JSON.stringify(e.meta, null, 2)}</pre>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </PlatformTableRegion>
        <nav className="ms-desk-pager ms-plat-audit-pager" aria-label="Audit history pagination">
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
      </PlatformSection>
    </div>
  );
}