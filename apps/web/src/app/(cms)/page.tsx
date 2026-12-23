import type { Metadata } from 'next';
import { getPayload } from 'payload';
import config from '@payload-config';
import { notFound } from 'next/navigation';
import { SiteShell } from '@/marketing-cms/components/SiteShell';
import { RenderBlocks } from '@/marketing-cms/components/RenderBlocks';
import { LivePreviewListener } from '@/marketing-cms/components/LivePreviewListener';
import { draftMode } from 'next/headers';
import { absoluteMarketingUrl } from '@/lib/site-origin';
import { cmsPageMetadata } from '@/components/marketing/page-meta';
import { getCmsPublicPageBySlug } from '@/lib/cms-public-page';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const page = await getCmsPublicPageBySlug('home');
  if (!page) return cmsPageMetadata('home', { title: 'Home' });
  return cmsPageMetadata('home', page);
}

export default async function HomePage() {
  const { isEnabled: isDraft } = await draftMode();
  const payload = await getPayload({ config });
  const result = await payload.find({
    collection: 'pages',
    where: {
      slug: { equals: 'home' },
      ...(isDraft ? {} : { _status: { equals: 'published' } }),
    },
    limit: 1,
    depth: 1,
    draft: isDraft,
    overrideAccess: isDraft,
  });

  const page = result.docs[0];
  if (!page) notFound();

  const softwareJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'MySkolOS',
    applicationCategory: 'EducationalApplication',
    operatingSystem: 'Web',
    description:
      'School management software for Nigerian KG–SSS schools: admissions, fees, results, attendance, and parent portal with database-per-school isolation.',
    url: absoluteMarketingUrl('/'),
    offers: {
      '@type': 'Offer',
      availability: 'https://schema.org/PreOrder',
      description: 'Commercial subscription pricing is not published yet (OD-20).',
    },
  };

  return (
    <SiteShell>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(softwareJsonLd) }}
      />
      {isDraft ? <LivePreviewListener /> : null}
      <RenderBlocks blocks={page.layout as never} />
    </SiteShell>
  );
}
