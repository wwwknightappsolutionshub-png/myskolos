import { getPayload } from 'payload';
import config from '@payload-config';
import { notFound } from 'next/navigation';
import { SiteShell } from '@/marketing-cms/components/SiteShell';
import { RenderBlocks } from '@/marketing-cms/components/RenderBlocks';
import { LivePreviewListener } from '@/marketing-cms/components/LivePreviewListener';
import { draftMode } from 'next/headers';
import { absoluteMarketingUrl } from '@/lib/site-origin';

export const dynamic = 'force-dynamic';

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
      'School operations software for Nigerian KG–SSS schools with database-per-school isolation and school-local sign-in.',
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
