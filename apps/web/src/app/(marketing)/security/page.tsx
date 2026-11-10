import { CtaLink } from '../../../components/marketing/CtaLink';
import { MarketingShell } from '../../../components/marketing/MarketingShell';
import { marketingMetadata } from '../../../components/marketing/page-meta';

export const metadata = marketingMetadata('/security');

export default function SecurityPage() {
  return (
    <MarketingShell activePath="/security">
      <header className="mkt-page-hero">
        <p className="mkt-kicker">Trust</p>
        <h1 className="mkt-display">Security posture</h1>
        <p className="mkt-lede">
          This page describes controls that exist in the product design and local implementation. It
          is not a certification, penetration-test report or legal compliance claim.
        </p>
      </header>
      <section className="mkt-section" aria-labelledby="controls-heading">
        <h2 id="controls-heading">Controls we implement</h2>
        <ul className="mkt-list">
          <li>
            <strong>Database-per-school isolation</strong> — school records live in that school’s
            database; the control plane holds lifecycle metadata, not a shared school-data schema.
          </li>
          <li>
            <strong>School-local identity</strong> — credentials and sessions are per school host;
            the same email may exist independently in different schools without a global identity
            index.
          </li>
          <li>
            <strong>Mandatory MFA</strong> — school and platform administrator sign-in require MFA
            after password verification.
          </li>
          <li>
            <strong>CSRF and host binding</strong> — mutating requests require CSRF; tenant
            resolution does not trust client-supplied database names or forged tenant headers.
          </li>
          <li>
            <strong>Support access</strong> — platform operators do not automatically see school
            records; explicit, time-limited support grants apply.
          </li>
          <li>
            <strong>Financial immutability</strong> — posted payments are not silently edited;
            discounts freeze at invoice issue; refunds are staff-recorded and audited separately
            from reversals.
          </li>
          <li>
            <strong>Private files</strong> — uploads quarantine and scan before publication; secrets
            stay out of client bundles.
          </li>
        </ul>
      </section>
      <section className="mkt-section mkt-section-alt" aria-labelledby="limits-heading">
        <h2 id="limits-heading">Limits and open work</h2>
        <ul className="mkt-list">
          <li>Production domain, cookie and TLS strategy remain open (OD-07).</li>
          <li>
            Live-data privacy/legal duties remain open (OD-12); evaluation uses synthetic data.
          </li>
          <li>No claim of completed external security audit or certification is made here.</li>
          <li>
            Contabo off-host backup and RPO/RTO targets are engineering goals — not proven and not an
            SLA.
          </li>
          <li>No uptime percentage, ISO/SOC, or NDPA certification claim is made on this page.</li>
        </ul>
        <div className="mkt-cta-row">
          <CtaLink href="/contact">Contact</CtaLink>
          <CtaLink href="/privacy" variant="secondary">
            Privacy notice
          </CtaLink>
        </div>
      </section>
    </MarketingShell>
  );
}
