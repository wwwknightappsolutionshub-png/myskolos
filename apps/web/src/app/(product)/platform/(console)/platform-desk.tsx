import type { ReactNode } from 'react';

/** Compact disclosure block — details on demand for platform Control Centre desks. */
export function PlatformDeskDisclosure({
  summary,
  children,
  defaultOpen = false,
  className,
}: {
  summary: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
}) {
  return (
    <details
      className={['ms-plat-disclosure', className].filter(Boolean).join(' ')}
      {...(defaultOpen ? { open: true } : {})}
    >
      <summary className="ms-plat-disclosure-summary">{summary}</summary>
      <div className="ms-plat-disclosure-body">{children}</div>
    </details>
  );
}

export function PlatformDeskCallout({ children }: { children: ReactNode }) {
  return <p className="ms-plat-callout">{children}</p>;
}

/** Grouped desk block with desk-panel chrome (category label). */
export function PlatformDeskCategory({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={['ms-desk-panel', 'ms-plat-category', className].filter(Boolean).join(' ')}
      aria-label={title}
    >
      <header className="ms-desk-panel-head">
        <div>
          <h2>{title}</h2>
          {description ? <p>{description}</p> : null}
        </div>
      </header>
      {children}
    </section>
  );
}

export function infraStatusClass(status: string): string {
  if (status === 'configured' || status === 'verified' || status === 'ok') {
    return 'ms-plat-status ms-plat-status--ok';
  }
  if (status === 'awaiting_owner' || status === 'not_configured') {
    return 'ms-plat-status ms-plat-status--pending';
  }
  return 'ms-plat-status ms-plat-status--warn';
}