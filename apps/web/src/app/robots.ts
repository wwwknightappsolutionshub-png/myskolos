import type { MetadataRoute } from 'next';
import { absoluteMarketingUrl } from '../lib/site-origin';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/app/',
        '/api/',
        '/welcome',
        '/welcome/',
        '/engine/',
        '/onboarding',
        '/onboarding/',
        '/platform/',
        '/staff/invitations/',
        '/admin/',
        '/login',
        '/login/',
        '/welcome',
        '/welcome/',
      ],
    },
    sitemap: absoluteMarketingUrl('/sitemap.xml'),
  };
}