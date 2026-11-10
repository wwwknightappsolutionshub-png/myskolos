import type { Metadata } from 'next';
import { marketingPageByPath } from '../../lib/marketing-pages';
import { absoluteMarketingUrl, resolveMarketingOrigin } from '../../lib/site-origin';

export function marketingMetadata(path: string, overrides?: Partial<Metadata>): Metadata {
  const page = marketingPageByPath(path);
  const title = page?.title ?? 'MySkolOS';
  const description =
    page?.description ??
    'MySkolOS helps Nigerian KG–SSS schools run admissions, academics, fees and portals with database-per-school isolation.';
  const canonical = absoluteMarketingUrl(path);
  const { productionConfigured } = resolveMarketingOrigin();

  return {
    title: path === '/' ? { absolute: 'MySkolOS — School operations for Nigerian schools' } : title,
    description,
    alternates: { canonical },
    openGraph: {
      title: path === '/' ? 'MySkolOS' : `${title} · MySkolOS`,
      description,
      url: canonical,
      type: 'website',
      siteName: 'MySkolOS',
    },
    twitter: {
      card: 'summary_large_image',
      title: path === '/' ? 'MySkolOS' : `${title} · MySkolOS`,
      description,
    },
    robots: productionConfigured
      ? { index: true, follow: true }
      : {
          // Local/loopback origins should not be treated as production index targets.
          index: true,
          follow: true,
        },
    ...overrides,
  };
}
