import {
  platformApiBase,
  platformCookieHeader,
} from '@/lib/platform-session';
import { summarizeTenantLifecycle } from '@/lib/platform-tenant-metrics';

export const dynamic = 'force-dynamic';

type TenantRow = {
  id: string;
  slug: string;
  lifecycle_state: string;
  primary_host: string;
};

type GrantRow = {
  id: string;
  tenantId: string;
  status: string;
  purpose: string;
  ticketRef: string;
  breakGlass: boolean;
  expiresAt: string;
};

type EmailSettings = {
  mode: string;
  fromAddress: string | null;
  updatedAt?: string;
};

async function loadDashboard() {
  const cookie = await platformCookieHeader();
  if (!cookie) {
    return {
      tenants: null as TenantRow[] | null,
      grants: null as GrantRow[] | null,
      email: null as EmailSettings | null,
      tenantsError: true,
      grantsError: true,
      emailError: true,
    };
  }
  const base = platformApiBase();
  const headers = { cookie };
  const [tenantsRes, grantsRes, emailRes] = await Promise.all([
    fetch(`${base}/api/v1/platform/tenants`, { headers, cache: 'no-store' }),
    fetch(`${base}/api/v1/platform/support-grants`, { headers, cache: 'no-store' }),
    fetch(`${base}/api/v1/platform/email-settings`, { headers, cache: 'no-store' }),
  ]);

  return {
    tenants: tenantsRes.ok
      ? (((await tenantsRes.json()) as { tenants?: TenantRow[] }).tenants ?? [])
      : null,
    grants: grantsRes.ok
      ? (((await grantsRes.json()) as { grants?: GrantRow[] }).grants ?? [])
      : null,
    email: emailRes.ok ? ((await emailRes.json()) as EmailSettings) : null,
    tenantsError: !tenantsRes.ok,
    grantsError: !grantsRes.ok,
    emailError: !emailRes.ok,
  };
}

function emailModeLabel(mode: string | undefined): string {
  switch (mode) {
    case 'outbox':
      return 'Outbox';
    case 'smtp':
      return 'SMTP';
    case 'disabled':
      return 'Disabled';
    default:
      return 'Unavailable';
  }
}

/**
 * Platform Overview — Premium Enterprise Control Centre home.
 * Hierarchy: attention → network pulse → operational records → activity.
 * Control-plane signals only; pupil/fee records stay behind OD-13 grants.
 */
export default async function PlatformHomePage() {
  const loadedAt = new Date().toISOString();
  const { tenants, grants, email, tenantsError, grantsError, emailError } =
    await loadDashboard();
  const schoolMetrics = tenants ? summarizeTenantLifecycle(tenants) : null;
  const pendingGrants =
    grants?.filter((g) => g.status === 'pending').length ?? null;
  const activeGrants =
    grants?.filter((g) => g.status === 'approved').length ?? null;
  const recentGrants = grants?.slice(0, 8) ?? [];
  const recentSchools = tenants?.slice(0, 10) ?? [];
  const tenantSlug = new Map((tenants ?? []).map((t) => [t.id, t.slug]));

  const inbox: Array<{
    id: string;
    href: string;
    title: string;
    detail: string;
    tone: 'warn' | 'info';
    cta: string;
  }> = [];

  if (!tenantsError && schoolMetrics && schoolMetrics.pending > 0) {
    inbox.push({
      id: 'pending-schools',
      href: '/platform/schools',
      title: `${schoolMetrics.pending} school${schoolMetrics.pending === 1 ? '' : 's'} pending activation`,
      detail: 'Registry entries not yet ACTIVE',
      tone: 'warn',
      cta: 'Review schools',
    });
  }
  if (!grantsError && pendingGrants != null && pendingGrants > 0) {
    inbox.push({
      id: 'pending-grants',
      href: '/platform/support-grants',
      title: `${pendingGrants} support grant${pendingGrants === 1 ? '' : 's'} need a decision`,
      detail: 'Independent approval required (OD-13)',
      tone: 'warn',
      cta: 'Open grants',
    });
  }
  if (emailError || !email?.fromAddress) {
    inbox.push({
      id: 'email-from',
      href: '/platform/email',
      title: emailError ? 'Email settings unavailable' : 'Reset-mail From address is unset',
      detail: 'Password-reset delivery for school accounts',
      tone: 'info',
      cta: 'Configure email',
    });
  }

  return (
    <div className="ms-ov ms-cc-page ms-desk">
      <header className="ms-cc-page-head">
        <div className="ms-cc-page-head-copy">
          <p className="ms-cc-kicker">Command Centre</p>
          <h1 className="ms-display">Overview</h1>
          <p>
            Work outstanding access and school lifecycle items first. This desk never shows pupil or
            fee records.
          </p>
          <p className="ms-cc-freshness">
            Snapshot loaded <time dateTime={loadedAt}>{loadedAt}</time> · Local Target A (synthetic)
          </p>
        </div>
        <div className="ms-cc-page-actions">
          <a className="ms-cc-page-btn" href="/platform/security-audit">
            Security audit
          </a>
          <a className="ms-cc-page-btn ms-cc-page-btn--primary" href="/platform/schools">
            School registry
          </a>
        </div>
      </header>

      <section className="ms-desk-inbox" aria-labelledby="desk-inbox-heading">
        <header className="ms-desk-block-head">
          <div>
            <h2 id="desk-inbox-heading">Needs attention</h2>
            <p>Highest-signal operator work for this session</p>
          </div>
          <span className="ms-desk-pill" aria-label={`${inbox.length} items`}>
            {inbox.length}
          </span>
        </header>
        {inbox.length === 0 ? (
          <p className="ms-desk-clear" role="status">
            Clear — no pending schools, grant approvals, or mail gaps in this snapshot.
          </p>
        ) : (
          <ul className="ms-desk-inbox-list">
            {inbox.map((item) => (
              <li key={item.id} data-tone={item.tone}>
                <div>
                  <strong>{item.title}</strong>
                  <span>{item.detail}</span>
                </div>
                <a href={item.href}>{item.cta}</a>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="ms-cc-pulse" aria-label="School network pulse">
        <a className="ms-cc-pulse-item" href="/platform/schools">
          <span className="ms-cc-pulse-label">Registered</span>
          <strong className="ms-cc-pulse-value">
            {schoolMetrics ? schoolMetrics.registered : '—'}
          </strong>
          <span className="ms-cc-pulse-note">{tenantsError ? 'Unavailable' : 'Open registry'}</span>
        </a>
        <a
          className="ms-cc-pulse-item"
          href="/platform/schools"
          data-tone={schoolMetrics && schoolMetrics.pending > 0 ? 'warn' : undefined}
        >
          <span className="ms-cc-pulse-label">Pending</span>
          <strong className="ms-cc-pulse-value">
            {schoolMetrics ? schoolMetrics.pending : '—'}
          </strong>
          <span className="ms-cc-pulse-note">Awaiting ACTIVE</span>
        </a>
        <a className="ms-cc-pulse-item" href="/platform/schools">
          <span className="ms-cc-pulse-label">Active</span>
          <strong className="ms-cc-pulse-value">
            {schoolMetrics ? schoolMetrics.active : '—'}
          </strong>
          <span className="ms-cc-pulse-note">Lifecycle ACTIVE</span>
        </a>
        <a
          className="ms-cc-pulse-item"
          href="/platform/support-grants"
          data-tone={!grantsError && (pendingGrants ?? 0) > 0 ? 'warn' : undefined}
        >
          <span className="ms-cc-pulse-label">Grants</span>
          <strong className="ms-cc-pulse-value">
            {grantsError ? '—' : `${pendingGrants ?? 0} / ${activeGrants ?? 0}`}
          </strong>
          <span className="ms-cc-pulse-note">Pending / active</span>
        </a>
        <a
          className="ms-cc-pulse-item"
          href="/platform/email"
          data-tone={emailError || !email?.fromAddress ? 'warn' : undefined}
        >
          <span className="ms-cc-pulse-label">Email</span>
          <strong className="ms-cc-pulse-value ms-cc-pulse-value--text">
            {emailError ? '—' : emailModeLabel(email?.mode)}
          </strong>
          <span className="ms-cc-pulse-note">
            {emailError ? 'Unavailable' : email?.fromAddress || 'From unset'}
          </span>
        </a>
      </section>

      <div className="ms-desk-grid">
        <section className="ms-desk-registry" aria-labelledby="desk-schools-heading">
          <header className="ms-desk-block-head">
            <div>
              <h2 id="desk-schools-heading">School registry</h2>
              <p>Control-plane tenants — searchable full directory on Schools</p>
            </div>
            <a className="ms-desk-link" href="/platform/schools">
              Open directory
            </a>
          </header>
          {tenantsError ? (
            <p className="ms-desk-muted" role="alert">
              School registry unavailable.
            </p>
          ) : recentSchools.length === 0 ? (
            <p className="ms-desk-muted">No schools registered yet.</p>
          ) : (
            <div className="ms-plat-table-wrap">
              <table className="ms-plat-table">
                <thead>
                  <tr>
                    <th scope="col">School</th>
                    <th scope="col">Host</th>
                    <th scope="col">State</th>
                    <th scope="col">
                      <span className="ms-sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {recentSchools.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <strong>{t.slug}</strong>
                      </td>
                      <td>
                        <code>{t.primary_host}</code>
                      </td>
                      <td>
                        <span className="ms-sg-status">{t.lifecycle_state}</span>
                      </td>
                      <td>
                        <a className="ms-desk-row-action" href={`/platform/schools?q=${encodeURIComponent(t.slug)}`}>
                          View
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <aside className="ms-desk-rail" aria-label="Support and activity">
          <section className="ms-desk-rail-card" aria-labelledby="desk-grants-heading">
            <header className="ms-desk-block-head">
              <div>
                <h2 id="desk-grants-heading">Support grants</h2>
                <p>Latest access requests</p>
              </div>
              <a className="ms-desk-link" href="/platform/support-grants">
                Manage
              </a>
            </header>
            {grantsError ? (
              <p className="ms-desk-muted" role="alert">
                Grant list unavailable.
              </p>
            ) : recentGrants.length === 0 ? (
              <p className="ms-desk-muted">No grants yet.</p>
            ) : (
              <ul className="ms-desk-grant-list">
                {recentGrants.map((g) => (
                  <li key={g.id}>
                    <div className="ms-desk-grant-top">
                      <span
                        className={
                          g.status === 'approved'
                            ? 'ms-sg-status ms-sg-status-ok'
                            : g.status === 'pending'
                              ? 'ms-sg-status ms-sg-status-pending'
                              : 'ms-sg-status'
                        }
                      >
                        {g.status}
                      </span>
                      {g.breakGlass ? <span className="ms-sg-glass">break-glass</span> : null}
                    </div>
                    <strong>{g.purpose}</strong>
                    <span>
                      {tenantSlug.get(g.tenantId) ?? 'school'} · {g.ticketRef}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
