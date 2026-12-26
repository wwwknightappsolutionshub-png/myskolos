'use client';
import { PlatformDeskCallout, PlatformSection, PlatformTableRegion } from '../../platform-desk';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, TextField } from '@myskolos/ui';
import { ccGet } from '@/lib/platform-cc-api';

type EventRow = {
  id: string;
  action: string;
  outcome: string;
  actorEmail: string | null;
  tenantId: string | null;
  createdAt: string;
};

type SessionRow = {
  sessionId: string;
  email: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  active: boolean;
};

type Review = {
  generatedAt: string;
  scopeNote: string;
  totalEvents: number;
  offset: number;
  limit: number;
  events: EventRow[];
  sessions: SessionRow[];
};

export function PrivilegedReviewPanel() {
  const [actorId, setActorId] = useState('');
  const [review, setReview] = useState<Review | null>(null);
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
      if (actorId.trim()) params.set('actorId', actorId.trim());
      try {
        const data = await ccGet<{ review: Review }>(`/users/privileged-review?${params}`);
        setReview(data.review);
        setOffset(nextOffset);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load privileged review');
      } finally {
        setLoading(false);
      }
    },
    [actorId],
  );

  useEffect(() => {
    void load(0);
  }, [load]);

  const total = review?.totalEvents ?? 0;

  if (loading && !review) {
    return <p className="ms-cc-freshness">Loading privileged-access review…</p>;
  }

  return (
    <div className="ms-plat-panel-stack ms-priv-review-panel">
      {error ? (
        <Alert tone="error">
          <strong>Error</strong>
          <p>{error}</p>
        </Alert>
      ) : null}
      {review ? (
        <PlatformDeskCallout className="ms-plat-callout--scope">{review.scopeNote}</PlatformDeskCallout>
      ) : null}

      <PlatformSection
        id="priv-filter-heading"
        className="ms-plat-section--after-callout"
        title="Filter"
        description="Optional — narrow privileged events by platform operator account ID."
      >
        <form
          className="ms-plat-inline-filter"
          onSubmit={(e) => {
            e.preventDefault();
            void load(0);
          }}
        >
          <TextField
            name="actorId"
            label="Actor account ID"
            value={actorId}
            onChange={(e) => setActorId(e.target.value)}
          />
          <Button type="submit" disabled={loading}>
            Apply
          </Button>
        </form>
      </PlatformSection>

      <PlatformSection
        id="priv-events-heading"
        title="Privileged actions"
        actions={
          <p className="ms-cc-freshness">
            {review ? `${offset + 1}–${Math.min(offset + limit, total)} of ${total}` : null}
          </p>
        }
      >
        <PlatformTableRegion>
          <table className="ms-plat-table">
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">Action</th>
              <th scope="col">Outcome</th>
              <th scope="col">Actor</th>
            </tr>
          </thead>
          <tbody>
            {(review?.events ?? []).map((e) => (
              <tr key={e.id}>
                <td>{new Date(e.createdAt).toLocaleString()}</td>
                <td>
                  <code>{e.action}</code>
                </td>
                <td>{e.outcome}</td>
                <td>{e.actorEmail ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </PlatformTableRegion>
        <nav className="ms-desk-pager" aria-label="Privileged events pagination">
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

      <PlatformSection
        id="priv-sessions-heading"
        title="Recent platform sessions"
        description="Session identifiers only — tokens are not shown."
      >
        <PlatformTableRegion>
          <table className="ms-plat-table">
          <thead>
            <tr>
              <th scope="col">Operator</th>
              <th scope="col">Started</th>
              <th scope="col">Expires</th>
              <th scope="col">State</th>
            </tr>
          </thead>
          <tbody>
            {(review?.sessions ?? []).map((s) => (
              <tr key={s.sessionId}>
                <td>{s.email}</td>
                <td>{new Date(s.createdAt).toLocaleString()}</td>
                <td>{new Date(s.expiresAt).toLocaleString()}</td>
                <td>{s.active ? 'Active' : s.revokedAt ? 'Revoked' : 'Expired'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </PlatformTableRegion>
      </PlatformSection>
    </div>
  );
}