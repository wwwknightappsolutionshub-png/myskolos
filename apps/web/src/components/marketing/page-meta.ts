import type { Metadata } from 'next';
import { marketingPageByPath } from '../../lib/marketing-pages';
import {
  readGoogleSiteVerification,
  readMetaDomainVerification,
} from '../../lib/marketing-analytics-config';
import { MARKETING_DEFAULT_DESCRIPTION, MARKETING_SITE_KEYWORDS } from '../../lib/marketing-keywords';
import { absoluteMarketingUrl, resolveMarketingOrigin } from '../../lib/site-origin';
import { MYSKOLOS_TAGLINE } from '../../marketing-cms/hero-v6-defaults';

const DEFAULT_OG_IMAGE = '/opengraph-image';
const DEFAULT_OG_WIDTH = 1200;
const DEFAULT_OG_HEIGHT = 630;

export function marketingSiteMetadata(
  env: Record<string, string | undefined> = process.env,
): Metadata {
  const { origin, productionConfigured } = resolveMarketingOrigin(env);
  const googleVerification = readGoogleSiteVerification(env);
  const facebookDomain = readMetaDomainVerification(env);

  const verification: Metadata['verification'] = {};
  if (googleVerification) verification.google = googleVerification;
  if (facebookDomain) {
    verification.other = { 'facebook-domain-verification': facebookDomain };
  }

  return {
    metadataBase: new URL(origin),
    keywords: [...MARKETING_SITE_KEYWORDS],
    applicationName: 'MySkolOS',
    category: 'education',
    ...(googleVerification || facebookDomain ? { verification } : {}),
    openGraph: {
      locale: 'en_NG',
      type: 'website',
      siteName: 'MySkolOS',
      images: [
        {
          url: DEFAULT_OG_IMAGE,
          width: DEFAULT_OG_WIDTH,
          height: DEFAULT_OG_HEIGHT,
          alt: `MySkolOS — ${MYSKOLOS_TAGLINE}`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      images: [DEFAULT_OG_IMAGE],
    },
    robots: productionConfigured
      ? { index: true, follow: true, googleBot: { index: true, follow: true } }
      : { index: false, follow: false, googleBot: { index: false, follow: false } },
  };
}

export function marketingMetadata(
  path: string,
  overrides?: Partial<Metadata>,
  env: Record<string, string | undefined> = process.env,
): Metadata {
  const page = marketingPageByPath(path);
  const title = page?.title ?? 'MySkolOS';
  const description = page?.description ?? MARKETING_DEFAULT_DESCRIPTION;
  const canonical = absoluteMarketingUrl(path, env);
  const { productionConfigured } = resolveMarketingOrigin(env);
  const homeTitle = 'MySkolOS | School management software for Nigerian schools';
  const ogTitle = path === '/' ? homeTitle : `${title} · MySkolOS`;
  const image = absoluteMarketingUrl(DEFAULT_OG_IMAGE, env);

  return {
    title: path === '/' ? { absolute: homeTitle } : title,
    description,
    alternates: { canonical },
    openGraph: {
      title: ogTitle,
      description,
      url: canonical,
      type: 'website',
      siteName: 'MySkolOS',
      locale: 'en_NG',
      images: [
        {
          url: image,
          width: DEFAULT_OG_WIDTH,
          height: DEFAULT_OG_HEIGHT,
          alt: `MySkolOS — ${MYSKOLOS_TAGLINE}`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: ogTitle,
      description,
      images: [image],
    },
    robots: productionConfigured
      ? { index: true, follow: true }
      : { index: false, follow: false },
    ...overrides,
  };
}

/** Payload CMS page → Next metadata (falls back to MKT-01 inventory copy). */
export function cmsPageMetadata(
  slug: string,
  page: {
    title: string;
    excerpt?: string | null;
    seoTitle?: string | null;
    seoDescription?: string | null;
  },
): Metadata {
  const path = slug === 'home' ? '/' : `/${slug}`;
  const inventory = marketingPageByPath(path);
  const description =
    page.seoDescription?.trim() ||
    page.excerpt?.trim() ||
    inventory?.description ||
    MARKETING_DEFAULT_DESCRIPTION;
  const absoluteTitle =
    page.seoTitle?.trim() ||
    (path === '/'
      ? 'MySkolOS | School management software for Nigerian schools'
      : `${page.title} · MySkolOS`);

  return marketingMetadata(path, {
    description,
    title: path === '/' ? { absolute: absoluteTitle } : page.seoTitle?.trim() || page.title,
    openGraph: {
      title: absoluteTitle,
      description,
    },
    twitter: {
      title: absoluteTitle,
      description,
    },
  });
}