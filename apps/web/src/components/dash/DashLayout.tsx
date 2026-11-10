import type { ReactNode } from 'react';
import type { NavIconName } from '@myskolos/ui';
import { RoleDeskCards } from './RoleDeskCards';
import { iconForHref } from '@/lib/destination-icon';

export type DashAction = {
  href: string;
  label: string;
  primary?: boolean;
};

export type DashStat = {
  label: string;
  value: string;
  note?: string;
  textValue?: boolean;
};

export type DashAttentionItem = {
  href: string;
  label: string;
  detail: string;
};

export type DashDestination = {
  href: string;
  label: string;
  detail: string;
  icon?: NavIconName;
};

export type DashDestinationGroup = {
  title: string;
  items: DashDestination[];
};

export function DashShell({
  children,
  compact,
  pageClass,
}: {
  children: ReactNode;
  compact?: boolean;
  pageClass?: string;
}) {
  const extra = [compact ? 'ms-ov--family' : '', pageClass ?? ''].filter(Boolean).join(' ');
  return (
    <div className={`ms-ov ms-ov--dash ms-cc-page ms-mod-hero-page${extra ? ` ${extra}` : ''}`}>
      {children}
    </div>
  );
}

/** Quiet enterprise page header — hierarchy without a KPI wall. */
export function DashHero({
  kicker,
  title,
  purpose,
  actions,
  aside,
  freshness,
}: {
  kicker: string;
  title: string;
  purpose?: string;
  actions?: DashAction[];
  aside?: ReactNode;
  freshness?: string;
}) {
  return (
    <header className="ms-cc-page-head">
      <div className="ms-cc-page-head-copy">
        <p className="ms-cc-kicker">{kicker}</p>
        <h1 className="ms-display">{title}</h1>
        {purpose ? <p>{purpose}</p> : null}
        {freshness ? <p className="ms-cc-freshness">{freshness}</p> : null}
      </div>
      {aside ? <div className="ms-cc-page-head-aside">{aside}</div> : null}
      {actions && actions.length > 0 ? (
        <div className="ms-cc-page-actions">
          {actions.map((action) => (
            <a
              key={action.href + action.label}
              className={`ms-cc-page-btn${action.primary ? ' ms-cc-page-btn--primary' : ''}`}
              href={action.href}
            >
              {action.label}
            </a>
          ))}
        </div>
      ) : null}
    </header>
  );
}

export function DashStats({
  items,
  label = 'Snapshot',
}: {
  items: DashStat[];
  label?: string;
}) {
  if (!items.length) return null;
  const cols = Math.min(Math.max(items.length, 2), 5);
  return (
    <section
      className="ms-cc-pulse"
      aria-label={label}
      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
    >
      {items.map((item) => (
        <article key={item.label} className="ms-cc-pulse-item">
          <span className="ms-cc-pulse-label">{item.label}</span>
          <strong
            className={`ms-cc-pulse-value${item.textValue ? ' ms-cc-pulse-value--text' : ''}`}
          >
            {item.value}
          </strong>
          {item.note ? <span className="ms-cc-pulse-note">{item.note}</span> : null}
        </article>
      ))}
    </section>
  );
}

export function DashAttention({
  items,
  emptyMessage,
}: {
  items: DashAttentionItem[];
  emptyMessage?: string;
}) {
  if (items.length === 0) {
    return emptyMessage ? (
      <p className="ms-ov-clear" role="status">
        {emptyMessage}
      </p>
    ) : null;
  }
  return (
    <section className="ms-ov-attention" aria-labelledby="dash-attention-heading">
      <div className="ms-ov-attention-head">
        <h2 id="dash-attention-heading">Needs attention</h2>
        <p>Highest-signal items from this area</p>
      </div>
      <ul className="ms-ov-attention-list">
        {items.map((item) => (
          <li key={item.href + item.label}>
            <a href={item.href}>
              <strong>{item.label}</strong>
              <span>{item.detail}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function DashBoard({
  title,
  subtitle,
  href,
  linkLabel = 'Open',
  children,
  wide,
}: {
  title: string;
  subtitle?: string;
  href?: string;
  linkLabel?: string;
  children: ReactNode;
  wide?: boolean;
}) {
  const headingId = `dash-board-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <section className={`ms-ov-board${wide ? ' ms-ov-board--wide' : ''}`} aria-labelledby={headingId}>
      <header className="ms-ov-board-head">
        <div>
          <h2 id={headingId}>{title}</h2>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
        {href ? <a href={href}>{linkLabel}</a> : null}
      </header>
      {children}
    </section>
  );
}

export function DashWorkbench({ children }: { children: ReactNode }) {
  return <div className="ms-ov-workbench">{children}</div>;
}

export function DashDestinations({
  items,
  groups,
  label = 'Related areas',
}: {
  items?: DashDestination[];
  groups?: DashDestinationGroup[];
  label?: string;
}) {
  const grouped =
    groups && groups.length > 0
      ? groups
      : items && items.length > 0
        ? [{ title: label, items }]
        : [];
  if (!grouped.length) return null;

  return (
    <nav className="ms-ov-navhub" aria-label={label}>
      {grouped.map((group) => (
        <section key={group.title} className="ms-ov-navhub-desk">
          {grouped.length > 1 ? <h3 className="ms-ov-navhub-title">{group.title}</h3> : null}
          <RoleDeskCards
            cards={group.items.map((item) => ({
              href: item.href,
              label: item.label,
              detail: item.detail,
              icon: item.icon ?? iconForHref(item.href),
            }))}
            label={group.title}
          />
        </section>
      ))}
    </nav>
  );
}
