import type { ReactNode } from 'react';

/** Stripe-inspired section — spacing over borders. */
export function PlatformSection({
  title,
  description,
  actions,
  children,
  id,
  className,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  id?: string;
  className?: string;
}) {
  const headingId = id ?? `plat-section-${title.replace(/\s+/g, '-').toLowerCase()}`;
  return (
    <section className={['ms-plat-section', className].filter(Boolean).join(' ')} aria-labelledby={headingId}>
      <header className="ms-plat-section-head">
        <div className="ms-plat-section-head-copy">
          <h2 id={headingId}>{title}</h2>
          {description ? <p>{description}</p> : null}
        </div>
        {actions ? <div className="ms-plat-section-actions">{actions}</div> : null}
      </header>
      <div className="ms-plat-section-body">{children}</div>
    </section>
  );
}

/** Scrollable table region — sticky header, no outer double border. */
export function PlatformTableRegion({
  children,
  caption,
  className,
}: {
  children: ReactNode;
  caption?: string;
  className?: string;
}) {
  return (
    <div className={['ms-plat-table-region', className].filter(Boolean).join(' ')}>
      {caption ? <p className="ms-plat-table-caption">{caption}</p> : null}
      <div className="ms-plat-table-scroll">{children}</div>
    </div>
  );
}

/** Overview metric card (home + module snapshots). */
export function PlatformMetricCard({
  label,
  value,
  note,
  textValue,
}: {
  label: string;
  value: ReactNode;
  note?: string;
  textValue?: boolean;
}) {
  return (
    <article className="ms-plat-metric-card">
      <span className="ms-plat-metric-label">{label}</span>
      <strong
        className={
          textValue ? 'ms-plat-metric-value ms-plat-metric-value--text' : 'ms-plat-metric-value'
        }
      >
        {value}
      </strong>
      {note ? <span className="ms-plat-metric-note">{note}</span> : null}
    </article>
  );
}

export function PlatformMetricGrid({ children }: { children: ReactNode }) {
  return (
    <div className="ms-plat-metric-grid" role="list">
      {children}
    </div>
  );
}