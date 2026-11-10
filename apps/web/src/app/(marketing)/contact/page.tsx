import { CtaLink } from '../../../components/marketing/CtaLink';
import { MarketingShell } from '../../../components/marketing/MarketingShell';
import { marketingMetadata } from '../../../components/marketing/page-meta';
import { ContactForm } from './contact-form';

export const metadata = marketingMetadata('/contact');

export default function ContactPage() {
  return (
    <MarketingShell activePath="/contact">
      <header className="mkt-page-hero">
        <p className="mkt-kicker">Talk to us</p>
        <h1 className="mkt-display">Contact</h1>
        <p className="mkt-lede">
          Start a local school evaluation, or leave an inquiry for the operator inbox. Email/SMS
          delivery to an external mailbox is not configured by default and is not claimed here.
        </p>
      </header>
      <section className="mkt-section" aria-labelledby="start-heading">
        <h2 id="start-heading">Fastest path</h2>
        <p>
          Provision a synthetic school on a local host. Live pupil data remains out of scope until
          privacy/legal gates pass.
        </p>
        <div className="mkt-cta-row">
          <CtaLink href="/onboarding">Begin school setup</CtaLink>
          <CtaLink href="/login" variant="secondary">
            Sign in
          </CtaLink>
        </div>
      </section>
      <section className="mkt-section mkt-section-alt" aria-labelledby="inquiry-heading">
        <h2 id="inquiry-heading">Operator inquiry</h2>
        <ContactForm />
      </section>
    </MarketingShell>
  );
}
