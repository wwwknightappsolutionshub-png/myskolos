import { MarketingShell } from '../../../components/marketing/MarketingShell';
import { PublishedPricing } from '../../../components/marketing/PublishedPricing';
import { marketingMetadata } from '../../../components/marketing/page-meta';

export const metadata = marketingMetadata('/pricing');

export default function PricingPage() {
  return (
    <MarketingShell activePath="/pricing">
      <header className="mkt-page-hero">
        <p className="mkt-kicker">Commercial terms</p>
        <h1 className="mkt-display">Pricing</h1>
      </header>
      <section className="mkt-section" aria-labelledby="pricing-status">
        <h2 id="pricing-status">Published plans</h2>
        <PublishedPricing />
      </section>
    </MarketingShell>
  );
}
