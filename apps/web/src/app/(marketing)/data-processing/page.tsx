import { MarketingShell } from '../../../components/marketing/MarketingShell';
import { PublishedNotice } from '../../../components/marketing/PublishedNotice';
import { marketingMetadata } from '../../../components/marketing/page-meta';

export const metadata = marketingMetadata('/data-processing');

export default function DataProcessingPage() {
  return (
    <MarketingShell activePath="/data-processing">
      <section className="mkt-section" aria-labelledby="dpa-body">
        <h2 id="dpa-body" className="mkt-kicker">
          Data processing
        </h2>
        <PublishedNotice kind="data_processing" />
      </section>
    </MarketingShell>
  );
}
