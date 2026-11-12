import { getPayload } from 'payload';
import config from '@payload-config';
import { featureStories, featureStoryLayout } from './components/featureStories';
import {
  aboutLayout,
  contactLayout,
  dataProcessingLayout,
  pricingPageLayout,
  privacyLayout,
  resourcesLayout,
  securityLayout,
  termsLayout,
} from './legacyPageLayouts';

type PageWrite = {
  title: string;
  slug: string;
  layout: unknown[];
};

async function upsertPage(
  payload: Awaited<ReturnType<typeof getPayload>>,
  data: PageWrite,
) {
  const existing = await payload.find({
    collection: 'pages',
    where: { slug: { equals: data.slug } },
    limit: 1,
    draft: true,
  });

  if (!existing.docs.length) {
    await payload.create({
      collection: 'pages',
      data: { ...data, _status: 'published' },
    });
    return 'created';
  }

  await payload.update({
    collection: 'pages',
    id: existing.docs[0].id,
    data: { ...data, _status: 'published' },
  });
  return 'updated';
}

export async function publishMovedPages() {
  const payload = await getPayload({ config });
  const pages: PageWrite[] = [
    ...Object.entries(featureStories).map(([slug, story]) => ({
      title: story.title,
      slug,
      layout: featureStoryLayout(story),
    })),
    { title: 'About MySkolOS', slug: 'about', layout: aboutLayout },
    { title: 'Contact', slug: 'contact', layout: contactLayout },
    { title: 'Security posture', slug: 'security', layout: securityLayout },
    { title: 'Resources', slug: 'resources', layout: resourcesLayout },
    { title: 'Terms of use', slug: 'terms', layout: termsLayout },
    { title: 'Privacy', slug: 'privacy', layout: privacyLayout },
    { title: 'Data processing', slug: 'data-processing', layout: dataProcessingLayout },
    { title: 'Pricing', slug: 'pricing', layout: pricingPageLayout },
  ];

  const results: Record<string, string> = {};
  for (const page of pages) {
    results[page.slug] = await upsertPage(payload, page);
  }
  return results;
}
