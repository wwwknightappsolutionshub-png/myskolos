'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Alert, Button, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import {
  isSelfRetrospectiveReview,
  retrospectiveSubmitErrorMessage,
  validateRetrospectiveNotes,
} from '@/lib/break-glass-retrospective';

type Grant = {
  id: string;
  tenantId: string;
  requesterId: string;
  approverId: string | null;
  purpose: string;
  ticketRef: string;
  dataDomains: string[];
  durationMinutes: number;
  status: string;
  startsAt?: string;
  expiresAt: string;
  createdAt?: string;
  breakGlass: boolean;
};

type TenantRow = { id: string; slug: string; lifecycle_state: string; primary_host: string };

type LoadState = 'loading' | 'ready' | 'error';

type GrantFilter = 'all' | 'pending' | 'approved' | 'revoked';

function formatExpiry(iso: string): string {
  return iso.replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
}

function statusClass(status: string): string {
  if (status === 'approved') return 'ms-sg-status ms-sg-status-ok';
  if (status === 'pending') return 'ms-sg-status ms-sg-status-pending';
  if (status === 'revoked') return 'ms-sg-status ms-sg-status-muted';
  return 'ms-sg-status';
}

export function SupportGrantsPanel({ currentAccountId }: { currentAccountId: string }) {
  const searchParams = useSearchParams();
  const urlTenantId = searchParams.get('tenantId')?.trim() ?? '';

  const [grants, setGrants] = useState<Grant[]>([]);
  const [tenants, setTenants] = useState<TenantRow[]>([]);
  const [tenantId, setTenantId] = useState(urlTenantId);
  const [purpose, setPurpose] = useState('');
  const [ticketRef, setTicketRef] = useState('');
  const [durationMinutes, setDurationMinutes] = useState('30');
  const [breakGlass, setBreakGlass] = useState(false);
  const [revokeReason, setRevokeReason] = useState('access no longer required');
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [overview, setOverview] = useState('');
  const [busy, setBusy] = useState(false);
  const [grantFilter, setGrantFilter] = useState<GrantFilter>('all');
  const [requestOpen, setRequestOpen] = useState(true);

  const [retroLoad, setRetroLoad] = useState<LoadState>('loading');
  const [retroPending, setRetroPending] = useState<Grant[]>([]);
  const [retroNotes, setRetroNotes] = useState<Record<string, string>>({});
  const [retroError, setRetroError] = useState<string | null>(null);
  const [retroStatus, setRetroStatus] = useState('');
  const [retroBusyId, setRetroBusyId] = useState<string | null>(null);

  const tenantById = useMemo(() => {
    const map = new Map<string, TenantRow>();
    for (const t of tenants) map.set(t.id, t);
    return map;
  }, [tenants]);

  const refreshRetrospective = useCallback(async () => {
    setRetroLoad('loading');
    setRetroError(null);
    try {
      const res = await browserApi('/platform/support-grants/break-glass/pending-retrospective', {
        method: 'GET',
        csrf: false,
      });
      if (!res.ok) {
        setRetroPending([]);
        setRetroLoad('error');
        setRetroError(
          res.status === 401
            ? 'Platform sign-in required to load retrospective reviews.'
            : 'Unable to load pending break-glass retrospective reviews.',
        );
        return;
      }
      const data = (await res.json()) as { grants?: Grant[] };
      setRetroPending(data.grants ?? []);
      setRetroLoad('ready');
    } catch {
      setRetroPending([]);
      setRetroLoad('error');
      setRetroError('Unable to load pending break-glass retrospective reviews.');
    }
  }, []);

  const refresh = useCallback(async () => {
    const [gRes, tRes] = await Promise.all([
      browserApi('/platform/support-grants', { method: 'GET', csrf: false }),
      browserApi('/platform/tenants', { method: 'GET', csrf: false }),
    ]);
    if (gRes.ok) {
      const data = (await gRes.json()) as { grants: Grant[] };
      setGrants(data.grants ?? []);
    }
    if (tRes.ok) {
      const data = (await tRes.json()) as { tenants: TenantRow[] };
      setTenants(data.tenants ?? []);
      setTenantId((prev) => {
        if (prev && data.tenants?.some((t) => t.id === prev)) return prev;
        if (urlTenantId && data.tenants?.some((t) => t.id === urlTenantId)) return urlTenantId;
        return data.tenants?.[0]?.id || '';
      });
    }
  }, [urlTenantId]);

  useEffect(() => {
    void refresh().catch(() => setError('Unable to load grants.'));
    void refreshRetrospective();
  }, [refresh, refreshRetrospective]);

  useEffect(() => {
    if (urlTenantId) {
      setTenantId(urlTenantId);
      setRequestOpen(true);
    }
  }, [urlTenantId]);

  async function onRequest(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setStatus('Requesting…');
    try {
      const res = await browserApi('/platform/support-grants', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          tenantId,
          purpose,
          ticketRef,
          durationMinutes: Number(durationMinutes),
          dataDomains: ['tenant_operations'],
          breakGlass,
        }),
      });
      if (!res.ok) {
        setError('Request failed (check purpose, ticket, and duration).');
        setStatus('');
        return;
      }
      setStatus(breakGlass ? 'Break-glass grant is active.' : 'Pending — needs independent approval.');
      setPurpose('');
      setTicketRef('');
      await refresh();
      await refreshRetrospective();
    } catch {
      setError('Request failed.');
      setStatus('');
    } finally {
      setBusy(false);
    }
  }

  async function approve(id: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi(`/platform/support-grants/${id}/approve`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        setError('Approve failed (self-approval is denied).');
        return;
      }
      setStatus('Grant approved.');
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi(`/platform/support-grants/${id}/revoke`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ reason: revokeReason }),
      });
      if (!res.ok) {
        setError('Revoke failed.');
        return;
      }
      setStatus('Grant revoked.');
      setOverview('');
      await refresh();
      await refreshRetrospective();
    } finally {
      setBusy(false);
    }
  }

  async function tryOverview(tid: string) {
    setBusy(true);
    setError(null);
    setOverview('');
    try {
      const res = await browserApi(`/platform/support/tenants/${tid}/overview`, {
        method: 'GET',
        csrf: false,
      });
      if (!res.ok) {
        setOverview('Denied — need an active approved grant with tenant_operations.');
        return;
      }
      const data = (await res.json()) as {
        slug: string;
        accountCount: number;
        lifecycleState: string;
      };
      setOverview(`${data.slug}: ${data.accountCount} accounts (${data.lifecycleState})`);
    } finally {
      setBusy(false);
    }
  }

  async function submitRetrospective(grantId: string) {
    const notes = retroNotes[grantId] ?? '';
    const check = validateRetrospectiveNotes(notes);
    if (!check.ok) {
      setRetroError(check.message ?? 'Invalid notes.');
      setRetroStatus('');
      return;
    }
    const grant = retroPending.find((g) => g.id === grantId);
    if (grant && isSelfRetrospectiveReview(currentAccountId, grant.requesterId)) {
      setRetroError(
        'Independent review required — you cannot review your own break-glass grant. The server will also deny this.',
      );
      setRetroStatus('');
      return;
    }

    setRetroBusyId(grantId);
    setRetroError(null);
    setRetroStatus('Recording review…');
    try {
      const res = await browserApi(`/platform/support-grants/${grantId}/retrospective-review`, {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({ notes: notes.trim() }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          code?: string;
          message?: string;
        } | null;
        setRetroError(retrospectiveSubmitErrorMessage(res.status, body));
        setRetroStatus('');
        return;
      }
      setRetroStatus('Retrospective review recorded.');
      setRetroNotes((prev) => {
        const next = { ...prev };
        delete next[grantId];
        return next;
      });
      await refreshRetrospective();
    } catch {
      setRetroError('Could not record retrospective review.');
      setRetroStatus('');
    } finally {
      setRetroBusyId(null);
    }
  }

  const pendingCount = grants.filter((g) => g.status === 'pending').length;
  const activeCount = grants.filter((g) => g.status === 'approved').length;
  const revokedCount = grants.filter((g) => g.status === 'revoked').length;
  const retroDue = retroLoad === 'ready' ? retroPending.length : null;

  const filteredGrants = useMemo(() => {
    if (grantFilter === 'all') return grants;
    return grants.filter((g) => g.status === grantFilter);
  }, [grants, grantFilter]);

  return (
    <div className="ms-sg-desk">
      <section className="ms-cc-pulse" aria-label="Grant snapshot">
        <div className="ms-cc-pulse-item" data-tone={pendingCount > 0 ? 'warn' : undefined}>
          <span className="ms-cc-pulse-label">Pending</span>
          <strong className="ms-cc-pulse-value">{pendingCount}</strong>
          <span className="ms-cc-pulse-note">Awaiting approval</span>
        </div>
        <div className="ms-cc-pulse-item">
          <span className="ms-cc-pulse-label">Active</span>
          <strong className="ms-cc-pulse-value">{activeCount}</strong>
          <span className="ms-cc-pulse-note">Approved now</span>
        </div>
        <div className="ms-cc-pulse-item">
          <span className="ms-cc-pulse-label">Revoked</span>
          <strong className="ms-cc-pulse-value">{revokedCount}</strong>
          <span className="ms-cc-pulse-note">Closed grants</span>
        </div>
        <div
          className="ms-cc-pulse-item"
          data-tone={retroDue !== null && retroDue > 0 ? 'warn' : undefined}
        >
          <span className="ms-cc-pulse-label">Retro due</span>
          <strong className="ms-cc-pulse-value">{retroDue === null ? '—' : retroDue}</strong>
          <span className="ms-cc-pulse-note">Break-glass review</span>
        </div>
      </section>

      {(error || status || overview) && (
        <div className="ms-sg-alerts">
          {error ? <Alert tone="error">{error}</Alert> : null}
          {status ? <Alert tone="info">{status}</Alert> : null}
          {overview ? <Alert tone="info">{overview}</Alert> : null}
        </div>
      )}

      <section className="ms-sg-workspace" aria-label="Support grants workspace">
        <div className="ms-sg-request">
          <header className="ms-sg-section-head">
            <div>
              <h2 id="sg-request-heading">Request access</h2>
              <p>One school · purpose + ticket · max 60 minutes · independent approve</p>
            </div>
            <button
              type="button"
              className="ms-sg-toggle"
              aria-expanded={requestOpen}
              aria-controls="sg-request-panel"
              onClick={() => setRequestOpen((v) => !v)}
            >
              {requestOpen ? 'Hide' : 'Show'}
            </button>
          </header>

          {requestOpen ? (
            <form
              id="sg-request-panel"
              onSubmit={onRequest}
              className="ms-sg-request-form"
              aria-labelledby="sg-request-heading"
            >
              <div className="ms-sg-request-grid">
                <div className="ms-field">
                  <label className="ms-label" htmlFor="sg-tenant">
                    School
                  </label>
                  <select
                    id="sg-tenant"
                    className="ms-input"
                    value={tenantId}
                    onChange={(e) => setTenantId(e.target.value)}
                    required
                  >
                    {tenants.length === 0 ? <option value="">No schools loaded</option> : null}
                    {tenants.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.slug} · {t.lifecycle_state}
                      </option>
                    ))}
                  </select>
                </div>
                <TextField
                  id="sg-purpose"
                  label="Purpose"
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  required
                  placeholder="Diagnose fee posting for tenant"
                  hint="Why support access is needed (3–500 characters, audited)."
                  maxLength={500}
                />
                <TextField
                  id="sg-ticket"
                  label="Ticket / incident ID"
                  value={ticketRef}
                  onChange={(e) => setTicketRef(e.target.value)}
                  required
                  placeholder="INC-1042"
                  hint="Linked ticket or incident reference (1–200 characters)."
                  maxLength={200}
                />
                <TextField
                  id="sg-duration"
                  label="Minutes"
                  inputMode="numeric"
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(e.target.value)}
                  required
                  max={60}
                  min={1}
                  placeholder="30"
                  hint="Grant duration in minutes (1–60; time-limited access)."
                />
              </div>

              <div className="ms-sg-request-foot">
                <label className="ms-sg-check" htmlFor="sg-break">
                  <input
                    id="sg-break"
                    type="checkbox"
                    checked={breakGlass}
                    onChange={(e) => setBreakGlass(e.target.checked)}
                  />
                  <span>
                    <strong>Break-glass</strong>
                    <span className="ms-sg-check-hint">Emergency only · incident ID · audited</span>
                  </span>
                </label>
                <Button type="submit" disabled={busy || !tenantId}>
                  {busy ? 'Working…' : breakGlass ? 'Open break-glass' : 'Submit request'}
                </Button>
              </div>
            </form>
          ) : null}
        </div>

        <div className="ms-sg-grants" aria-labelledby="sg-list-heading">
          <header className="ms-sg-section-head">
            <div>
              <h2 id="sg-list-heading">Grants</h2>
              <p>Approve, revoke, or open a scoped school overview under an active grant.</p>
            </div>
            <div className="ms-sg-revoke-inline">
              <TextField
                id="sg-revoke-reason"
                label="Revoke reason"
                value={revokeReason}
                onChange={(e) => setRevokeReason(e.target.value)}
                placeholder="Work complete — revoke access"
                hint="Audited reason when revoking (3–500 characters)."
                maxLength={500}
              />
            </div>
          </header>

          <div className="ms-sg-filters" role="tablist" aria-label="Filter grants by status">
            {(
              [
                ['all', 'All', grants.length],
                ['pending', 'Pending', pendingCount],
                ['approved', 'Active', activeCount],
                ['revoked', 'Revoked', revokedCount],
              ] as const
            ).map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={grantFilter === key}
                className="ms-sg-filter"
                data-active={grantFilter === key ? 'true' : undefined}
                onClick={() => setGrantFilter(key)}
              >
                {label}
                <span>{count}</span>
              </button>
            ))}
          </div>

          {filteredGrants.length === 0 ? (
            <p className="ms-empty ms-sg-empty">No grants in this filter.</p>
          ) : (
            <ul className="ms-sg-card-list">
              {filteredGrants.map((g) => {
                const school = tenantById.get(g.tenantId);
                const canApprove =
                  g.status === 'pending' && g.requesterId !== currentAccountId;
                const canRevoke = g.status === 'pending' || g.status === 'approved';
                const canOverview = g.status === 'approved';
                return (
                  <li key={g.id} className="ms-sg-card" data-status={g.status}>
                    <div className="ms-sg-card-main">
                      <div className="ms-sg-card-top">
                        <span className={statusClass(g.status)}>{g.status}</span>
                        {g.breakGlass ? <span className="ms-sg-glass">break-glass</span> : null}
                        <strong className="ms-sg-card-school">
                          {school?.slug ?? 'Unknown school'}
                        </strong>
                      </div>
                      <p className="ms-sg-card-purpose">{g.purpose}</p>
                      <dl className="ms-sg-card-meta">
                        <div>
                          <dt>Ticket</dt>
                          <dd>
                            <code>{g.ticketRef}</code>
                          </dd>
                        </div>
                        <div>
                          <dt>Expires</dt>
                          <dd>
                            <time dateTime={g.expiresAt}>{formatExpiry(g.expiresAt)}</time>
                          </dd>
                        </div>
                        <div>
                          <dt>Duration</dt>
                          <dd>{g.durationMinutes} min</dd>
                        </div>
                      </dl>
                    </div>
                    <div className="ms-sg-actions">
                      {canApprove ? (
                        <Button type="button" disabled={busy} onClick={() => void approve(g.id)}>
                          Approve
                        </Button>
                      ) : null}
                      {canOverview ? (
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => void tryOverview(g.tenantId)}
                        >
                          Overview
                        </Button>
                      ) : null}
                      {canRevoke ? (
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => void revoke(g.id)}
                        >
                          Revoke
                        </Button>
                      ) : null}
                      {!canApprove && !canRevoke && !canOverview ? (
                        <span className="ms-sg-actions-none">No actions</span>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="ms-sg-retro" aria-labelledby="sg-retro-heading">
          <header className="ms-sg-section-head">
            <div>
              <h2 id="sg-retro-heading">Break-glass retrospective</h2>
              <p>
                Independent review after the one-business-day window — not the original requester.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              disabled={retroLoad === 'loading' || retroBusyId !== null}
              onClick={() => void refreshRetrospective()}
            >
              {retroLoad === 'loading' ? 'Loading…' : 'Refresh'}
            </Button>
          </header>

          {(retroError || retroStatus) && (
            <div className="ms-sg-alerts">
              {retroError ? <Alert tone="error">{retroError}</Alert> : null}
              {retroStatus ? <Alert tone="info">{retroStatus}</Alert> : null}
            </div>
          )}

          {retroLoad === 'loading' ? (
            <p className="ms-ov-quiet" role="status">
              Loading pending retrospective reviews…
            </p>
          ) : null}

          {retroLoad === 'error' ? (
            <p className="ms-empty" role="alert">
              Pending retrospective list unavailable. Use Refresh after fixing access.
            </p>
          ) : null}

          {retroLoad === 'ready' && retroPending.length === 0 ? (
            <p className="ms-empty">No break-glass grants awaiting retrospective review.</p>
          ) : null}

          {retroLoad === 'ready' && retroPending.length > 0 ? (
            <ul className="ms-sg-retro-list">
              {retroPending.map((g) => {
                const school = tenantById.get(g.tenantId);
                const self = isSelfRetrospectiveReview(currentAccountId, g.requesterId);
                const notesId = `sg-retro-notes-${g.id}`;
                const created = g.createdAt ?? g.startsAt;
                return (
                  <li key={g.id} className="ms-sg-retro-card">
                    <div className="ms-sg-retro-meta">
                      <div className="ms-sg-card-top">
                        <span className="ms-sg-status ms-sg-status-pending">review due</span>
                        <span className="ms-sg-glass">break-glass</span>
                      </div>
                      <strong>{g.purpose}</strong>
                      <p>
                        {school?.slug ?? g.tenantId} · <code>{g.ticketRef}</code>
                      </p>
                      <p className="ms-sg-retro-ids">
                        Requester <code>{g.requesterId}</code>
                        {created ? (
                          <>
                            {' · '}
                            <time dateTime={created}>{formatExpiry(created)}</time>
                          </>
                        ) : null}
                      </p>
                      {self ? (
                        <Alert tone="error">
                          You requested this grant. Another platform operator must record the review.
                        </Alert>
                      ) : null}
                    </div>
                    <div className="ms-sg-retro-form">
                      <label className="ms-label" htmlFor={notesId}>
                        Review notes
                      </label>
                      <textarea
                        id={notesId}
                        className="ms-input ms-sg-retro-notes"
                        rows={3}
                        value={retroNotes[g.id] ?? ''}
                        onChange={(e) =>
                          setRetroNotes((prev) => ({ ...prev, [g.id]: e.target.value }))
                        }
                        placeholder="Independent assessment of the emergency access"
                        disabled={self || retroBusyId === g.id}
                        maxLength={2000}
                      />
                      <div className="ms-sg-retro-actions">
                        <Button
                          type="button"
                          disabled={self || retroBusyId !== null}
                          onClick={() => void submitRetrospective(g.id)}
                        >
                          {retroBusyId === g.id ? 'Submitting…' : 'Record review'}
                        </Button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      </section>
    </div>
  );
}
