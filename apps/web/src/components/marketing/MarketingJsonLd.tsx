import { absoluteMarketingUrl } from '@/lib/site-origin';

export function MarketingOrganizationJsonLd() {
  const payload = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        name: 'MySkolOS',
        url: absoluteMarketingUrl('/'),
        logo: absoluteMarketingUrl('/pwa/icon-512.png'),
        description:
          'School operations platform for Nigerian KG–SSS schools: fees, results, attendance, and family communication.',
      },
      {
        '@type': 'WebSite',
        name: 'MySkolOS',
        url: absoluteMarketingUrl('/'),
        inLanguage: 'en-NG',
        publisher: { '@type': 'Organization', name: 'MySkolOS' },
      },
    ],
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(payload) }}
    />
  );
}