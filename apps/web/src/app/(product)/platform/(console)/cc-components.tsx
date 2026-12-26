import type { ReactNode } from 'react';
import {
  CONNECTION_STATUS_LABEL,
  PLATFORM_MENU_GROUPS,
  type ConnectionStatus,
  type PlatformMenuGroup,
  type PlatformToolDef,
  countToolsByStatus,
} from '@/lib/platform-control-centre';
import type { DashAction, DashStat } from '@/components/dash/DashLayout';
import { PlatformDeskDisclosure, PlatformTableRegion } from './platform-desk';

export function ConnectionBadge({ status }: { status: ConnectionStatus }) {
  const tone =
    status === 'CONNECTED'
      ? 'ms-cc-badge ms-cc-badge-ok'
      : status === 'PARTIALLY_CONNECTED'
        ? 'ms-cc-badge ms-cc-badge-partial'
        : status === 'RESTRICTED'
          ? 'ms-cc-badge ms-cc-badge-restricted'
          : status === 'DEFERRED'
            ? 'ms-cc-badge ms-cc-badge-deferred'
            : 'ms-cc-badge ms-cc-badge-gap';
  return <span className={tone}>{CONNECTION_STATUS_LABEL[status]}</span>;
}

function relatedDestinationGroups(groupId: string) {
  const others = PLATFORM_MENU_GROUPS.filter((g) => g.id !== groupId);
  const pick = (ids: string[]) =>
    others
      .filter((g) => ids.includes(g.id))
      .map((g) => ({ href: g.href, label: g.navLabel, detail: g.label }));

  return [
    {
      title: 'Operate',
      items: pick(['schools', 'grants', 'services', 'email', 'account']).slice(0, 3),
    },
    {
      title: 'Govern',
      items: pick(['readiness', 'security-audit', 'operations', 'users', 'privacy']).slice(0, 3),
    },
    {
      title: 'Observe',
      items: pick(['health', 'analytics', 'reports', 'backup', 'docs']).slice(0, 3),
    },
  ].filter((g) => g.items.length > 0);
}

const STATUS_ORDER: ConnectionStatus[] = [
  'CONNECTED',
  'PARTIALLY_CONNECTED',
  'NOT_CONNECTED',
  'RESTRICTED',
  'DEFERRED',
];

/** Shared shell — modern desk chrome for Control Centre modules. */
export function PlatformModuleShell({
  group,
  title,
  purpose,
  actions,
  stats,
  children,
  showRelated = true,
  showCatalogCoverage = true,
  kicker,
}: {
  group: PlatformMenuGroup;
  title?: string;
  purpose?: string;
  actions?: DashAction[];
  stats?: DashStat[];
  children: ReactNode;
  showRelated?: boolean;
  /** When false, omit the catalog coverage pulse when no page stats are provided. */
  showCatalogCoverage?: boolean;
  kicker?: string;
}) {
  const counts = countToolsByStatus(group);
  const gapTools = group.tools.filter(
    (t) =>
      t.status === 'NOT_CONNECTED' ||
      t.status === 'DEFERRED' ||
      t.status === 'RESTRICTED',
  );
  const related = showRelated ? relatedDestinationGroups(group.id) : [];
  const pageTitle = title ?? group.label;
  const pagePurpose = purpose ?? group.purpose;
  const loadedAt = new Date().toISOString();

  return (
    <div className="ms-ov ms-cc-page ms-desk-page">
      <header className="ms-cc-page-head">
        <div className="ms-cc-page-head-copy">
          <p className="ms-cc-kicker">{kicker ?? 'Platform Control Centre'}</p>
          <h1 className="ms-display">{pageTitle}</h1>
          <p>{pagePurpose}</p>
          <p className="ms-cc-freshness">
            Snapshot <time dateTime={loadedAt}>{loadedAt}</time> · Local Target A (synthetic)
          </p>
        </div>
        <div className="ms-cc-page-head-aside">
          <ul className="ms-desk-status-chips" aria-label="Tool connection summary">
            {STATUS_ORDER.map((key) =>
              counts[key] > 0 ? (
                <li key={key}>
                  <ConnectionBadge status={key} />
                  <span>{counts[key]}</span>
                </li>
              ) : null,
            )}
          </ul>
          {actions && actions.length > 0 ? (
            <div className="ms-cc-page-actions">
              {actions.map((a) => (
                <a
                  key={a.href + a.label}
                  className={
                    a.primary ? 'ms-cc-page-btn ms-cc-page-btn--primary' : 'ms-cc-page-btn'
                  }
                  href={a.href}
                >
                  {a.label}
                </a>
              ))}
            </div>
          ) : null}
        </div>
      </header>

      {stats && stats.length > 0 ? (
        <section
          className="ms-cc-pulse ms-desk-pulse-compact ms-plat-pulse-row"
          aria-label={`${group.navLabel} snapshot`}
        >
          {stats.map((s) => (
            <div key={s.label} className="ms-cc-pulse-item">
              <span className="ms-cc-pulse-label">{s.label}</span>
              <strong className={s.textValue ? 'ms-cc-pulse-value ms-cc-pulse-value--text' : 'ms-cc-pulse-value'}>
                {s.value}
              </strong>
              {s.note ? <span className="ms-cc-pulse-note">{s.note}</span> : null}
            </div>
          ))}
        </section>
      ) : showCatalogCoverage ? (
        <section className="ms-plat-catalog-coverage" aria-labelledby="plat-catalog-coverage-heading">
          <header className="ms-plat-catalog-coverage-head">
            <h2 id="plat-catalog-coverage-heading">Catalog coverage</h2>
            <span className="ms-plat-disclosure-meta">
              {counts.CONNECTED > 0 ? `${counts.CONNECTED} connected` : 'No connected tools'}
              {counts.PARTIALLY_CONNECTED > 0 ? ` · ${counts.PARTIALLY_CONNECTED} partial` : ''}
            </span>
          </header>
          <section className="ms-cc-pulse ms-desk-pulse-compact ms-plat-pulse-row" aria-label="Catalog coverage">
            {STATUS_ORDER.map((key) =>
              counts[key] > 0 ? (
                <div key={key} className="ms-cc-pulse-item">
                  <span className="ms-cc-pulse-label">{CONNECTION_STATUS_LABEL[key]}</span>
                  <strong className="ms-cc-pulse-value">{counts[key]}</strong>
                  <span className="ms-cc-pulse-note">catalog tools</span>
                </div>
              ) : null,
            )}
          </section>
        </section>
      ) : null}

      <div className="ms-desk-layout ms-desk-layout--solo">
        <div className="ms-desk-main ms-plat-page-body">{children}</div>
      </div>

      {showRelated && (gapTools.length > 0 || related.length > 0) ? (
        <PlatformDeskDisclosure
          className="ms-plat-disclosure--foot"
          summary={
            <>
              Context &amp; shortcuts
              <span className="ms-plat-disclosure-meta">
                {gapTools.length > 0 ? `${Math.min(gapTools.length, 6)} gaps` : 'Destinations only'}
              </span>
            </>
          }
        >
          <footer className="ms-desk-foot" aria-label="Module context">
            {gapTools.length > 0 ? (
              <section className="ms-desk-foot-card">
                <header className="ms-desk-foot-head">
                  <h2>Coverage gaps</h2>
                  <p>Honest catalog — not live feeds</p>
                </header>
                <ul className="ms-desk-gap-grid">
                  {gapTools.slice(0, 6).map((tool) => (
                    <li key={tool.id}>
                      <div className="ms-desk-gap-top">
                        <strong>{tool.title}</strong>
                        <ConnectionBadge status={tool.status} />
                      </div>
                      <span>{tool.dependency ?? tool.purpose}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {related.length > 0 ? (
              <section className="ms-desk-foot-card">
                <header className="ms-desk-foot-head">
                  <h2>Related destinations</h2>
                  <p>Jump without leaving the desk</p>
                </header>
                <div className="ms-desk-dest-cols">
                  {related.map((section) => (
                    <div key={section.title} className="ms-desk-dest-col">
                      <h3>{section.title}</h3>
                      <ul className="ms-desk-dest-links">
                        {section.items.map((item) => (
                          <li key={item.href}>
                            <a href={item.href} title={item.detail}>
                              {item.label}
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </footer>
        </PlatformDeskDisclosure>
      ) : null}
    </div>
  );
}

export function ToolCard({ tool, children }: { tool: PlatformToolDef; children?: ReactNode }) {
  const actionable = tool.status === 'CONNECTED' || tool.status === 'PARTIALLY_CONNECTED';
  return (
    <article
      className="ms-desk-panel ms-cc-tool"
      data-status={tool.status}
      data-tool-id={tool.id}
    >
      <header className="ms-desk-panel-head">
        <div>
          <h2>{tool.title}</h2>
          <p>{tool.purpose}</p>
        </div>
        <ConnectionBadge status={tool.status} />
      </header>
      {tool.dependency ? (
        <p className="ms-cc-dep">
          <strong>Dependency:</strong> {tool.dependency}
        </p>
      ) : null}
      {tool.columns && tool.columns.length > 0 ? (
        <PlatformTableRegion className="ms-cc-schema">
          <table className="ms-plat-table">
            <caption className="ms-sr-only">
              Intended columns{actionable ? '' : ' — no live rows until connected'}
            </caption>
            <thead>
              <tr>
                {tool.columns.map((c) => (
                  <th key={c} scope="col">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={tool.columns.length} className="ms-cc-schema-empty">
                  {tool.status === 'CONNECTED'
                    ? 'See live content on this page.'
                    : 'No live rows — interface reserved until the dependency is met. This is not an empty success.'}
                </td>
              </tr>
            </tbody>
          </table>
        </PlatformTableRegion>
      ) : null}
      {children}
      {!actionable ? (
        <p className="ms-cc-action-blocked" role="status">
          Actions for this tool are disabled until the dependency is satisfied.
        </p>
      ) : null}
    </article>
  );
}

export function ToolGrid({
  group,
  excludeIds,
  onlyIds,
}: {
  group: PlatformMenuGroup;
  excludeIds?: readonly string[];
  onlyIds?: readonly string[];
}) {
  const tools = group.tools.filter((t) => {
    if (onlyIds) return onlyIds.includes(t.id);
    if (excludeIds) return !excludeIds.includes(t.id);
    return true;
  });
  return (
    <div className="ms-desk-tool-grid">
      {tools.map((t) => (
        <ToolCard key={t.id} tool={t} />
      ))}
    </div>
  );
}

export function DisabledAction({ label }: { label: string }) {
  return (
    <button type="button" className="ms-btn ms-btn-secondary" disabled aria-disabled="true">
      {label}
    </button>
  );
}

/** @deprecated Prefer PlatformModuleShell desk header; kept for rare custom pages. */
export function PlatformPageHeader({
  title,
  purpose,
  group,
  actions,
}: {
  title: string;
  purpose: string;
  group?: PlatformMenuGroup;
  actions?: DashAction[];
}) {
  const counts = group ? countToolsByStatus(group) : null;
  return (
    <header className="ms-cc-page-head">
      <div className="ms-cc-page-head-copy">
        <p className="ms-cc-kicker">Platform Control Centre</p>
        <h1 className="ms-display">{title}</h1>
        <p>{purpose}</p>
      </div>
      <div className="ms-cc-page-head-aside">
        {counts ? (
          <ul className="ms-desk-status-chips" aria-label="Tool connection summary">
            {(Object.keys(counts) as ConnectionStatus[]).map((key) =>
              counts[key] > 0 ? (
                <li key={key}>
                  <ConnectionBadge status={key} />
                  <span>{counts[key]}</span>
                </li>
              ) : null,
            )}
          </ul>
        ) : null}
        {actions && actions.length > 0 ? (
          <div className="ms-cc-page-actions">
            {actions.map((a) => (
              <a
                key={a.href + a.label}
                className={a.primary ? 'ms-cc-page-btn ms-cc-page-btn--primary' : 'ms-cc-page-btn'}
                href={a.href}
              >
                {a.label}
              </a>
            ))}
          </div>
        ) : null}
      </div>
    </header>
  );
}
