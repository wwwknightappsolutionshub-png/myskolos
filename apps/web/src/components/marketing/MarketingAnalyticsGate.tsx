import { readMarketingAnalyticsConfig } from '@/lib/marketing-analytics-config';
import { MarketingAnalytics } from './MarketingAnalytics';

export function MarketingAnalyticsGate() {
  const config = readMarketingAnalyticsConfig();
  return <MarketingAnalytics {...config} />;
}