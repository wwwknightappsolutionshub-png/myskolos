import Link from 'next/link';
import { MarketingShell } from '../../../components/marketing/MarketingShell';
import { marketingMetadata } from '../../../components/marketing/page-meta';

export const metadata = marketingMetadata('/terms');

export default function TermsPage() {
  return (
    <MarketingShell activePath="/terms">
      <header className="mkt-page-hero">
        <p className="mkt-kicker">Legal</p>
        <h1 className="mkt-display">Terms of use</h1>
        <p className="mkt-lede">
          Interim terms for browsing the public marketing site and running local evaluation
          onboarding. Not a production SaaS agreement.
        </p>
      </header>
      <section className="mkt-section" aria-labelledby="terms-body">
        <h2 id="terms-body">Evaluation use</h2>
        <ul className="mkt-list">
          <li>
            The software and documentation are provided for evaluation and development. Production
            readiness has not been declared.
          </li>
          <li>
            Do not upload live pupil, guardian, staff or financial records into evaluation
            environments while OD-12 remains open.
          </li>
          <li>
            Do not attempt to access another school’s tenant, bypass authentication, or probe
            systems beyond authorised testing.
          </li>
          <li>
            Marketing claims on this site are limited to implemented capabilities. Deferred modules
            are labelled as such.
          </li>
          <li>
            Published pricing and commercial contracts are not offered on this site until OD-18 /
            OD-20 are resolved.
          </li>
        </ul>
        <p>
          Related pages: <Link href="/privacy">Privacy</Link>,{' '}
          <Link href="/security">Security</Link>, <Link href="/contact">Contact</Link>.
        </p>
      </section>
    </MarketingShell>
  );
}
