import Link from 'next/link';
import type { ReactNode } from 'react';

import { MARKETING_NAV } from '../../lib/marketing-pages';
import { PublicLogo, PublishedTestimonials } from './PublicMarks';

export function MarketingShell({
  children,
  activePath,
}: {
  children: ReactNode;
  activePath?: string;
}) {
  return (
    <div className="mkt">
      <a className="mkt-skip" href="#main">
        Skip to content
      </a>

      <div className="mkt-notice" role="note">
        One school record. Admissions, attendance, results, fees, and family access, kept apart per
        school.
      </div>

      <header className="mkt-header">
        <Link href="/" className="mkt-brand">
          <PublicLogo />
          <span className="mkt-brand-name">MySkolOS</span>
        </Link>

        <nav className="mkt-nav" aria-label="Marketing">
          {MARKETING_NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={activePath === item.href ? 'page' : undefined}
            >
              {item.label}
            </Link>
          ))}
          <Link href="/welcome" className="mkt-nav-quiet">
            Sign in
          </Link>
          <Link href="/contact" className="mkt-nav-cta">
            Request access
          </Link>
        </nav>
      </header>

      <main id="main" className="mkt-main" tabIndex={-1}>
        {children}
      </main>

      <footer className="mkt-footer">
        <div className="mkt-footer-top">
          <Link href="/" className="mkt-brand mkt-brand-on-dark">
            <PublicLogo />
            <span className="mkt-brand-name">MySkolOS</span>
          </Link>
          <nav className="mkt-footer-nav" aria-label="Footer">
            <Link href="/modules">Modules</Link>
            <Link href="/security">Security</Link>
            <Link href="/pricing">Pricing</Link>
            <Link href="/resources">Resources</Link>
            <Link href="/about">About</Link>
            <Link href="/contact">Contact</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/data-processing">Data processing</Link>
            <Link href="/terms">Terms</Link>
          </nav>
        </div>

        <div className="mkt-footer-modules" aria-label="Product areas">
          <Link href="/modules">Admissions &amp; enrolment</Link>
          <Link href="/modules">Attendance &amp; results</Link>
          <Link href="/modules">Fees &amp; receipts</Link>
          <Link href="/modules">Staff &amp; portals</Link>
          <Link href="/security">School-local security</Link>
        </div>

        <PublishedTestimonials />
        <div className="mkt-footer-bottom">
          <p>© {new Date().getFullYear()} MySkolOS · Built for Nigerian KG–SSS schools</p>
          <p className="mkt-footer-note">
            Synthetic records stay available for testing. Real school records can be stored when the
            platform owner adds them. Production readiness has not been established. Body face: Anek
            Latin (OFL). Display face: Bricolage Grotesque (OFL) until a licensed Morganite-SemiBold
            file is supplied.
          </p>
        </div>
      </footer>
    </div>
  );
}
