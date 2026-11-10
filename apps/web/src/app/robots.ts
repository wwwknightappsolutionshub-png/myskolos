import type { MetadataRoute } from 'next';
import { absoluteMarketingUrl } from '../lib/site-origin';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/app/', '/api/', '/login', '/onboarding', '/platform/'],
    },
    sitemap: absoluteMarketingUrl('/sitemap.xml'),
  };
}
