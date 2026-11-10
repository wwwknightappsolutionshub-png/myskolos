import Link from 'next/link';
import { MarketingShell } from '../../../components/marketing/MarketingShell';
import { marketingMetadata } from '../../../components/marketing/page-meta';

export const metadata = marketingMetadata('/about');

export default function AboutPage() {
  return (
    <MarketingShell activePath="/about">
      <header className="mkt-page-hero">
        <p className="mkt-kicker">Organisation</p>
        <h1 className="mkt-display">About MySkolOS</h1>
        <p className="mkt-lede">
          MySkolOS is an original school-management product aimed at Nigerian schools from
          Kindergarten through Senior Secondary School.
        </p>
      </header>
      <section className="mkt-section" aria-labelledby="about-intent">
        <h2 id="about-intent">Intent</h2>
        <p>
          The product focuses on school operations that schools actually run: structure, admissions,
          teaching, results, fees, staff, communication and portals — with tenant isolation treated
          as a first-order requirement (one school, one PostgreSQL database).
        </p>
        <p>
          Reference screenshots from other products are inspiration only. MySkolOS uses its own
          brand palette, information architecture and copy. No customer logos, testimonials or
          school counts are fabricated here.
        </p>
        <p>
          The project is under active local development. A production deployment and service-level
          commitments have not been established.
        </p>
        <p>
          <Link href="/modules">Browse modules</Link>
          {' · '}
          <Link href="/security">Security</Link>
          {' · '}
          <Link href="/contact">Contact</Link>
        </p>
      </section>
    </MarketingShell>
  );
}
