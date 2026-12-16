import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { BrandMark } from '@myskolos/ui';
import './auth-removed.css';

export const metadata: Metadata = {
  title: 'Page not found',
  robots: { index: false, follow: false },
};

export default function LegacyAuthRemovedPage() {
  return (
    <Scope id="main" className="ar-shell" tabIndex={-1}>
      <div className="ar-orbit" aria-hidden="true">
        <span className="ar-ring ar-ring--a" />
        <span className="ar-ring ar-ring--b" />
        <span className="ar-ring ar-ring--c" />
      </div>
      <header className="ar-brand">
        <BrandMark size={48} />
        <span>MySkolOS</span>
      </header>
      <h1 className="ar-title">This address is no longer available</h1>
      <p className="ar-lede">
        That sign-in link has moved. If you are a staff member or guardian, open your school&apos;s
        welcome page from the link your school shared — not an old bookmark.
      </p>
      <p className="ar-code" aria-hidden="true">
        404
      </p>
      <Link className="ar-home-btn" href="/">
        Return Home
      </Link>
    </Scope>
  );
}

function Scope({
  id,
  className,
  tabIndex,
  children,
}: {
  id: string;
  className: string;
  tabIndex: number;
  children: ReactNode;
}) {
  return (
    <main id={id} className={className} tabIndex={tabIndex}>
      {children}
    </main>
  );
}