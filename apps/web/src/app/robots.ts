import type { MetadataRoute } from 'next';
import { absoluteMarketingUrl } from '../lib/site-origin';
import { MARKETING_CMS_ADMIN_PATH } from '../lib/marketing-cms-admin-path';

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
        `${MARKETING_CMS_ADMIN_PATH}/`,
        '/login',
        '/login/',
        '/welcome',
        '/welcome/',
      ],
    },
    sitemap: absoluteMarketingUrl('/sitemap.xml'),
  };
}