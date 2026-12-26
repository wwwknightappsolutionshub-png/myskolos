'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, TextField, SelectMenu } from '@myskolos/ui';
import { ccGet, ccPost } from '@/lib/platform-cc-api';
import { browserApi } from '@/lib/browser-api';
import { PlatformDeskDisclosure, PlatformSection, PlatformTableRegion } from './platform-desk';

function useLoad<T>(loader: () => Promise<T>, reloadKey = '') {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await loaderRef.current());
    } catch (e) {
      setData(null);
      setError(e instanceof Error ? e.message : 'Load failed');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload, reloadKey]);
  return { data, error, loading, reload, setError };
}

export function LiveAccountsPanel() {
  const { data, error, loading, reload, setError } = useLoad(
    async () => (await ccGet<{ accounts: Array<Record<string, unknown>> }>('/accounts')).accounts,
  );
  const [statusMsg, setStatusMsg] = useState('');
  async function setStatus(id: string, status: 'active' | 'suspended') {
    setStatusMsg('');
    try {
      await ccPost(`/accounts/${id}/status`, { status }, 200);
      setStatusMsg(`Account ${status}.`);
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Update failed');
    }
  }
  return (
    <PlatformSection
      title="Platform administrator directory"
      description="GET /platform/cc/accounts — no passwords or MFA secrets"
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {statusMsg ? <Alert tone="info">{statusMsg}</Alert> : null}
      {loading ? <p className="ms-ov-quiet">Loading…</p> : null}
      {data ? (
        <PlatformTableRegion>
          <table className="ms-plat-table">
            <thead>
              <tr>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
                <th>MFA</th>
                <th>Sessions</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.map((a) => (
                <tr key={String(a.id)}>
                  <td>{String(a.email)}</td>
                  <td>{String(a.roleLabel ?? 'Platform owner (Super admin)')}</td>
                  <td>
                    <span className="ms-sg-status">{String(a.status)}</span>
                  </td>
                  <td>{a.mfaEnabled ? 'yes' : 'no'}</td>
                  <td>{String(a.activeSessionCount)}</td>
                  <td>
                    <div className="ms-cc-actions">
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => void setStatus(String(a.id), 'suspended')}
                      >
                        Suspend
                      </Button>
                      <Button type="button" variant="secondary" onClick={() => void setStatus(String(a.id), 'active')}>
                        Activate
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </PlatformTableRegion>
      ) : null}
    </PlatformSection>
  );
}

const AUDIT_PAGE_SIZE = 10;

export function LiveAuditPanel({
  actionPrefix,
  limit,
  title = 'Audit events',
  hint,
  showAllLink = true,
  pageSize = AUDIT_PAGE_SIZE,
}: {
  actionPrefix?: string;
  /** Cap visible rows without pagination (e.g. overview mini-feed). */
  limit?: number;
  title?: string;
  hint?: string;
  /** Hide the “All” jump when already on the security-audit page. */
  showAllLink?: boolean;
  /** Max rows per page when paginating (ignored when `limit` is set). */
  pageSize?: number;
}) {
  const [page, setPage] = useState(1);
  const q = actionPrefix ? `?actionPrefix=${encodeURIComponent(actionPrefix)}` : '';
  const { data, error, loading, reload } = useLoad(
    async () => (await ccGet<{ events: Array<Record<string, unknown>> }>(`/audit-events${q}`)).events,
    actionPrefix ?? '',
  );

  useEffect(() => {
    setPage(1);
  }, [actionPrefix, data?.length]);

  const paginate = limit == null;
  const size = Math.max(1, pageSize);
  const total = data?.length ?? 0;
  const pageCount = paginate ? Math.max(1, Math.ceil(total / size)) : 1;
  const safePage = Math.min(page, pageCount);
  const rows = data
    ? limit != null
      ? data.slice(0, limit)
      : data.slice((safePage - 1) * size, safePage * size)
    : null;
  const defaultHint =
    hint ??
    `From audit_events${actionPrefix ? ` · prefix ${actionPrefix}` : ''}${
      limit != null ? ` · latest ${limit}` : ` · ${size} per page`
    }`;

  return (
    <PlatformSection
      title={title}
      description={defaultHint}
      actions={
        <div className="ms-ov-side-actions">
          {showAllLink ? <a href="/platform/security-audit">All</a> : null}
          <Button type="button" variant="secondary" onClick={() => void reload()}>
            Refresh
          </Button>
        </div>
      }
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {loading ? <p className="ms-ov-quiet">Loading…</p> : null}
      {rows && rows.length === 0 ? <p className="ms-empty">No matching audit events yet.</p> : null}
      {rows && rows.length > 0 ? (
        <>
          <PlatformTableRegion>
            <table className="ms-plat-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Action</th>
                  <th>Outcome</th>
                  <th>Actor</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => (
                  <tr key={String(e.id)}>
                    <td>
                      <time dateTime={String(e.createdAt)}>{String(e.createdAt)}</time>
                    </td>
                    <td>
                      <code>{String(e.action)}</code>
                    </td>
                    <td>
                      <span
                        className={
                          String(e.outcome).toLowerCase() === 'success' ||
                          String(e.outcome).toLowerCase() === 'ok'
                            ? 'ms-sg-status ms-sg-status-ok'
                            : String(e.outcome).toLowerCase().includes('fail') ||
                                String(e.outcome).toLowerCase().includes('deny')
                              ? 'ms-sg-status ms-sg-status-pending'
                              : 'ms-sg-status'
                        }
                      >
                        {String(e.outcome)}
                      </span>
                    </td>
                    <td>
                      <code>{e.actorId ? String(e.actorId).slice(0, 8) : '—'}</code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </PlatformTableRegion>
          {paginate && total > size ? (
            <nav className="ms-desk-pager" aria-label={`${title} pagination`}>
              <p className="ms-desk-pager-meta">
                {(safePage - 1) * size + 1}–{Math.min(safePage * size, total)} of {total}
              </p>
              <div className="ms-desk-pager-actions">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <span className="ms-desk-pager-page">
                  Page {safePage} / {pageCount}
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={safePage >= pageCount}
                  onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
                >
                  Next
                </Button>
              </div>
            </nav>
          ) : null}
        </>
      ) : null}
    </PlatformSection>
  );
}

export function LiveAnalyticsPanel({ compact = false }: { compact?: boolean }) {
  const { data, error, loading, reload } = useLoad(
    async () => (await ccGet<{ summary: Record<string, unknown> }>('/analytics/summary')).summary,
  );
  const a = data?.platformAccounts as Record<string, number> | undefined;
  return (
    <section className={`ms-sg-panel${compact ? ' ms-ov-analytics-compact' : ''}`}>
      <header className="ms-sg-panel-head ms-ov-side-head">
        <div>
          <h2>Live signals</h2>
          <p>{compact ? 'Accounts, audit, workers' : 'Derived from control-plane queries'}</p>
        </div>
        <div className="ms-ov-side-actions">
          {compact ? <a href="/platform/analytics">Analytics</a> : null}
          <Button type="button" variant="secondary" onClick={() => void reload()}>
            Refresh
          </Button>
        </div>
      </header>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {loading ? <p className="ms-ov-quiet">Loading…</p> : null}
      {data ? (
        <ul
          className={compact ? 'ms-ov-signal-list' : 'ms-ov-metrics'}
          aria-label="Live analytics"
        >
          <li>
            <span className="ms-ov-metric-label">Platform MFA</span>
            <strong>{a ? `${a.mfaEnabled}/${a.total}` : '—'}</strong>
          </li>
          <li>
            <span className="ms-ov-metric-label">Audit (24h)</span>
            <strong>{String(data.auditLast24h ?? '—')}</strong>
          </li>
          <li>
            <span className="ms-ov-metric-label">Worker receipts</span>
            <strong>{String(data.workerReceipts ?? '—')}</strong>
          </li>
          {!compact ? (
            <>
              <li>
                <span className="ms-ov-metric-label">Active schools</span>
                <strong>
                  {String((data.tenants as Record<string, number> | undefined)?.active ?? '—')}
                </strong>
              </li>
              <li>
                <span className="ms-ov-metric-label">Approved grants</span>
                <strong>
                  {String((data.grants as Record<string, number> | undefined)?.approved ?? '—')}
                </strong>
              </li>
            </>
          ) : null}
        </ul>
      ) : null}
    </section>
  );
}

export function LiveSchoolsLifecyclePanel() {
  const [tenants, setTenants] = useState<Array<{ id: string; slug: string; lifecycle_state: string }>>(
    [],
  );
  const [tenantId, setTenantId] = useState('');
  const [toState, setToState] = useState('SUSPENDING');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await browserApi('/platform/tenants', { method: 'GET', csrf: false });
    if (!res.ok) throw new Error('Unable to load tenants');
    const data = (await res.json()) as { tenants: typeof tenants };
    setTenants(data.tenants ?? []);
    setTenantId((prev) => prev || data.tenants?.[0]?.id || '');
  }, []);

  useEffect(() => {
    void load().catch((e) => setErr(e instanceof Error ? e.message : 'Load failed'));
  }, [load]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    setMsg('');
    try {
      await ccPost(`/tenants/${tenantId}/lifecycle`, { toState, reason }, 200);
      setMsg(`Lifecycle updated to ${toState}.`);
      setReason('');
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Update failed');
    }
  }

  return (
    <section className="ms-sg-panel">
      <header className="ms-sg-panel-head">
        <h2>Lifecycle transitions (safe set)</h2>
        <p>ACTIVE↔SUSPENDING↔SUSPENDED only. Deletion/offboarding stays restricted.</p>
      </header>
      {err ? <Alert tone="error">{err}</Alert> : null}
      {msg ? <Alert tone="info">{msg}</Alert> : null}
      <form className="ms-cc-filters" onSubmit={onSubmit}>
        <label className="ms-label" htmlFor="life-tenant">
          Tenant
        </label>
        <SelectMenu id="life-tenant" className="ms-input" value={tenantId} onChange={setTenantId} options={[...tenants.map((t) => ({ value: String(t.id), label: `${t.slug} (${t.lifecycle_state})` }))]} />
        <label className="ms-label" htmlFor="life-state">
          To state
        </label>
        <SelectMenu id="life-state" className="ms-input" value={toState} onChange={setToState} options={[{ value: "SUSPENDING", label: "SUSPENDING" }, { value: "SUSPENDED", label: "SUSPENDED" }, { value: "ACTIVE", label: "ACTIVE" }]} />
        <TextField
          id="life-reason"
          label="Reason"
          value={reason}
          onChange={(ev) => setReason(ev.target.value)}
          required
        />
        <Button type="submit">Apply transition</Button>
      </form>
    </section>
  );
}

export function LiveCrudListPanel(props: {
  title: string;
  hint: string;
  loadPath: string;
  listKey: string;
  columns: Array<{ key: string; label: string }>;
  createPath?: string;
  createFields?: Array<{ name: string; label: string; placeholder?: string }>;
  createExtra?: Record<string, unknown>;
  createExpectedStatus?: number;
  createDisclosureSummary?: string;
  createLead?: string;
  createSubmitLabel?: string;
  sectionClassName?: string;
}) {
  const { data, error, loading, reload, setError } = useLoad(async () => {
    const json = await ccGet<Record<string, unknown>>(props.loadPath);
    const raw = json[props.listKey];
    return Array.isArray(raw) ? (raw as Array<Record<string, unknown>>) : [];
  }, `${props.loadPath}:${props.listKey}`);
  const [form, setForm] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    if (!props.createPath) return;
    setMsg('');
    try {
      await ccPost(props.createPath, { ...props.createExtra, ...form }, props.createExpectedStatus ?? 201);
      setMsg('Saved.');
      setForm({});
      await reload();
    } catch (ex) {
      setError(ex instanceof Error ? ex.message : 'Save failed');
    }
  }

  return (
    <PlatformSection
      className={props.sectionClassName}
      title={props.title}
      description={props.hint}
      actions={
        <Button type="button" variant="secondary" onClick={() => void reload()}>
          Refresh
        </Button>
      }
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {msg ? <Alert tone="info">{msg}</Alert> : null}
      {loading ? <p className="ms-ov-quiet">Loading…</p> : null}
      {data && data.length === 0 && !loading ? (
        <p className="ms-empty ms-flags-empty">No records yet.</p>
      ) : null}
      {data && data.length > 0 ? (
        <PlatformTableRegion className="ms-plat-table-region--above-form">
          <table className="ms-plat-table">
            <thead>
              <tr>
                {props.columns.map((c) => (
                  <th key={c.key}>{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.map((row, idx) => (
                <tr key={String(row.id ?? idx)}>
                  {props.columns.map((c) => (
                    <td key={c.key}>
                      {row[c.key] == null ? '—' : String(row[c.key])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </PlatformTableRegion>
      ) : null}

      {props.createPath && props.createFields ? (
        <PlatformDeskDisclosure
          className="ms-plat-disclosure--create"
          summary={props.createDisclosureSummary ?? 'Add or update record'}
        >
          {props.createLead ? (
            <p className="ms-plat-disclosure-lead">{props.createLead}</p>
          ) : null}
          <form onSubmit={onCreate} className="ms-plat-crud-create-form">
            <div className="ms-plat-form-grid ms-plat-form-grid--stacked">
              {props.createFields.map((f) => (
                <TextField
                  key={f.name}
                  id={`cc-${props.listKey}-${f.name}`}
                  label={f.label}
                  value={form[f.name] ?? ''}
                  placeholder={f.placeholder}
                  onChange={(ev) => setForm((prev) => ({ ...prev, [f.name]: ev.target.value }))}
                  required
                />
              ))}
            </div>
            <div className="ms-plat-form-actions ms-plat-form-actions--compact">
              <Button type="submit">{props.createSubmitLabel ?? 'Create'}</Button>
            </div>
          </form>
        </PlatformDeskDisclosure>
      ) : null}
    </PlatformSection>
  );
}

export function LivePreferencesPanel() {
  const { data, error, loading, reload, setError } = useLoad(
    async () =>
      (await ccGet<{ preferences: Record<string, unknown> }>('/me/preferences')).preferences,
  );
  const [msg, setMsg] = useState('');
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setMsg('');
    try {
      await ccPost(
        '/me/preferences',
        {
          notifyEmail: fd.get('notifyEmail') === 'on',
          notifySecurity: fd.get('notifySecurity') === 'on',
          notifyBilling: fd.get('notifyBilling') === 'on',
        },
        200,
      );
      setMsg('Preferences saved.');
      await reload();
    } catch (ex) {
      setError(ex instanceof Error ? ex.message : 'Save failed');
    }
  }
  if (loading) return <p className="ms-ov-quiet">Loading preferences…</p>;
  return (
    <PlatformSection
      title="Notification preferences"
      description="Persisted per platform account"
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {msg ? <Alert tone="info">{msg}</Alert> : null}
      <form onSubmit={save} className="ms-cc-actions" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
        <label className="ms-em-check">
          <input name="notifyEmail" type="checkbox" defaultChecked={Boolean(data?.notifyEmail)} /> Email notices
        </label>
        <label className="ms-em-check">
          <input
            name="notifySecurity"
            type="checkbox"
            defaultChecked={Boolean(data?.notifySecurity)}
          />{' '}
          Security notices
        </label>
        <label className="ms-em-check">
          <input
            name="notifyBilling"
            type="checkbox"
            defaultChecked={Boolean(data?.notifyBilling)}
          />{' '}
          Billing notices (manual records only)
        </label>
        <Button type="submit">Save preferences</Button>
      </form>
    </PlatformSection>
  );
}

export function LiveConfigPanel() {
  const { data, error, loading, reload, setError } = useLoad(
    async () => (await ccGet<{ entries: Array<Record<string, unknown>> }>('/config')).entries,
  );
  const [key, setKey] = useState('lab.display_name');
  const [valuePublic, setValuePublic] = useState('MySkolOS lab');
  const [msg, setMsg] = useState('');
  async function onSave(e: FormEvent) {
    e.preventDefault();
    setMsg('');
    try {
      await ccPost('/config', { key, valuePublic, description: 'Public lab setting' }, 200);
      setMsg('Config saved (secrets rejected by API).');
      await reload();
    } catch (ex) {
      setError(ex instanceof Error ? ex.message : 'Save failed');
    }
  }
  return (
    <PlatformSection
      title="Public configuration registry"
      description="Non-secret public keys only. Mutable email delivery lives on Email settings — the API rejects password/token values."
      actions={
        <Button type="button" variant="secondary" disabled={loading} onClick={() => void reload()}>
          Refresh
        </Button>
      }
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {msg ? <Alert tone="info">{msg}</Alert> : null}
      {loading ? <p className="ms-ov-quiet">Loading…</p> : null}
      {data && data.length > 0 ? (
        <PlatformTableRegion className="ms-plat-table-region--registry">
          <table className="ms-plat-table">
            <thead>
              <tr>
                <th>Key</th>
                <th>Value</th>
                <th>Updated</th>
              </tr>
            </thead>
            <tbody>
              {data.map((e) => (
                <tr key={String(e.key)}>
                  <td>
                    <code>{String(e.key)}</code>
                  </td>
                  <td>{String(e.valuePublic)}</td>
                  <td>{String(e.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </PlatformTableRegion>
      ) : !loading ? (
        <p className="ms-empty ms-flags-empty">No public config rows yet.</p>
      ) : null}
      <form onSubmit={onSave} className="ms-plat-inline-filter ms-plat-inline-filter--wide ms-plat-config-form">
        <TextField id="cfg-key" label="Key" value={key} onChange={(e) => setKey(e.target.value)} required />
        <TextField
          id="cfg-val"
          label="Public value"
          value={valuePublic}
          onChange={(e) => setValuePublic(e.target.value)}
          required
        />
        <Button type="submit">Save</Button>
      </form>
    </PlatformSection>
  );
}

export function LiveReportsPanel() {
  const { data, error, loading, reload } = useLoad(
    async () => (await ccGet<{ report: Record<string, unknown> }>('/reports/bundle')).report,
  );
  return (
    <section className="ms-sg-panel">
      <header className="ms-sg-panel-head ms-ov-side-head">
        <div>
          <h2>Platform report bundle</h2>
          <p>Aggregates from live control-plane queries</p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void reload()}>
          Refresh
        </Button>
      </header>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {loading ? <p className="ms-ov-quiet">Loading…</p> : null}
      {data ? (
        <dl className="ms-ov-email">
          <div>
            <dt>Generated</dt>
            <dd>{String(data.generatedAt)}</dd>
          </div>
          <div>
            <dt>Backup inventory count</dt>
            <dd>{String(data.backupCount)}</dd>
          </div>
          <div>
            <dt>Open incidents</dt>
            <dd>{String(data.openIncidents)}</dd>
          </div>
          <div>
            <dt>Release records</dt>
            <dd>{String(data.releaseCount)}</dd>
          </div>
        </dl>
      ) : null}
    </section>
  );
}

export function RestrictedActionNote({ code, message }: { code: string; message: string }) {
  return (
    <p className="ms-cc-note" role="status">
      <strong>{code}:</strong> {message}
    </p>
  );
}
