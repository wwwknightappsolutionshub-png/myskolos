import { MarketingLeadsClient } from './marketing-leads-client';

export const dynamic = 'force-dynamic';

export default function PlatformMarketingLeadsPage() {
  return (
    <div className="ms-platform-page">
      <header className="ms-platform-page-head">
        <h1>Marketing leads</h1>
        <p className="ms-ov-quiet">
          Public site contact submissions. One row per email; autoresponse is limited to once per 24
          hours.
        </p>
      </header>
      <MarketingLeadsClient />
    </div>
  );
}