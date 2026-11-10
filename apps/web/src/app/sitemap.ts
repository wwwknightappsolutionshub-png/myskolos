import type { MetadataRoute } from 'next';
import { MARKETING_PAGES } from '../lib/marketing-pages';
import { absoluteMarketingUrl } from '../lib/site-origin';

export default function sitemap(): MetadataRoute.Sitemap {
  return MARKETING_PAGES.filter((p) => p.sitemap).map((page) => ({
    url: absoluteMarketingUrl(page.path),
    lastModified: new Date(),
    changeFrequency: page.changeFrequency,
    priority: page.priority,
  }));
}
