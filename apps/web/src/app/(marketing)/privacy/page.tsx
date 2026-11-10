import { MarketingShell } from '../../../components/marketing/MarketingShell';
import { PublishedNotice } from '../../../components/marketing/PublishedNotice';
import { marketingMetadata } from '../../../components/marketing/page-meta';

export const metadata = marketingMetadata('/privacy');

export default function PrivacyPage() {
  return (
    <MarketingShell activePath="/privacy">
      <section className="mkt-section" aria-labelledby="privacy-body">
        <h2 id="privacy-body" className="mkt-kicker">
          Privacy
        </h2>
        <PublishedNotice kind="privacy" />
      </section>
    </MarketingShell>
  );
}
