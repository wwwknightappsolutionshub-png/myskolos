import config from '@payload-config';
import { draftMode } from 'next/headers';
import { getPayload } from 'payload';

export type CmsPublicPage = {
  title: string;
  slug: string;
  excerpt?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
};

export async function getCmsPublicPageBySlug(slug: string): Promise<CmsPublicPage | null> {
  const { isEnabled: isDraft } = await draftMode();
  const payload = await getPayload({ config });
  const result = await payload.find({
    collection: 'pages',
    where: {
      slug: { equals: slug },
      ...(isDraft ? {} : { _status: { equals: 'published' } }),
    },
    limit: 1,
    depth: 0,
    draft: isDraft,
    overrideAccess: isDraft,
  });

  const doc = result.docs[0];
  if (!doc) return null;

  return {
    title: String(doc.title ?? ''),
    slug: String(doc.slug ?? slug),
    excerpt: typeof doc.excerpt === 'string' ? doc.excerpt : null,
    seoTitle: typeof doc.seoTitle === 'string' ? doc.seoTitle : null,
    seoDescription: typeof doc.seoDescription === 'string' ? doc.seoDescription : null,
  };
}