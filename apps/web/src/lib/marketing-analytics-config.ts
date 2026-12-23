/** Runtime analytics IDs (set in deploy `.env` — no rebuild required when unset at image build). */

export type MarketingAnalyticsConfig = {
  enabled: boolean;
  gtmId?: string;
  gaMeasurementId?: string;
  metaPixelId?: string;
};

export function readMarketingAnalyticsConfig(
  env: Record<string, string | undefined> = process.env,
): MarketingAnalyticsConfig {
  const gtmId = env.GTM_ID?.trim() || env.NEXT_PUBLIC_GTM_ID?.trim() || undefined;
  const gaMeasurementId =
    env.GA_MEASUREMENT_ID?.trim() || env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim() || undefined;
  const metaPixelId =
    env.META_PIXEL_ID?.trim() || env.NEXT_PUBLIC_META_PIXEL_ID?.trim() || undefined;

  const hasIds = Boolean(gtmId || gaMeasurementId || metaPixelId);
  const explicitOff =
    env.MARKETING_ANALYTICS === '0' || env.NEXT_PUBLIC_MARKETING_ANALYTICS === '0';
  const explicitOn =
    env.MARKETING_ANALYTICS === '1' || env.NEXT_PUBLIC_MARKETING_ANALYTICS === '1';
  const production = env.NODE_ENV === 'production';

  const enabled = hasIds && !explicitOff && (explicitOn || production);

  return {
    enabled,
    gtmId,
    gaMeasurementId,
    metaPixelId,
  };
}

export function readGoogleSiteVerification(
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  return env.GOOGLE_SITE_VERIFICATION?.trim() || env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION?.trim();
}

export function readMetaDomainVerification(
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  return (
    env.META_DOMAIN_VERIFICATION?.trim() || env.NEXT_PUBLIC_META_DOMAIN_VERIFICATION?.trim()
  );
}