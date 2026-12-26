import type { ReactNode } from 'react';
import { PlatformSection, PlatformTableRegion } from './platform-layout';

export { PlatformSection, PlatformTableRegion };

/** Enterprise section wrapper — prefer over raw `ms-desk-panel`. */
export function PlatformDeskPanel({
  title,
  description,
  actions,
  children,
  className,
  id,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <PlatformSection
      title={title}
      description={description}
      actions={actions}
      className={className}
      id={id}
    >
      {children}
    </PlatformSection>
  );
}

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

/** Grouped desk block with enterprise section chrome (category label). */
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
    <PlatformSection title={title} description={description} className={['ms-plat-category', className].filter(Boolean).join(' ')}>
      {children}
    </PlatformSection>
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