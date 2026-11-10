import Link from 'next/link';
import type { ReactNode } from 'react';

/** Accessible CTA: native link styled as a button (avoids invalid button-inside-link nesting). */
export function CtaLink({
  href,
  children,
  variant = 'primary',
}: {
  href: string;
  children: ReactNode;
  variant?: 'primary' | 'secondary' | 'ghost';
}) {
  const className =
    variant === 'secondary'
      ? 'mkt-btn mkt-btn-secondary'
      : variant === 'ghost'
        ? 'mkt-btn mkt-btn-ghost'
        : 'mkt-btn';
  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}
