import type { Metadata } from 'next';
import { getPayload } from 'payload';
import config from '@payload-config';
import { notFound } from 'next/navigation';
import { SiteShell } from '@/marketing-cms/components/SiteShell';
import { RenderBlocks } from '@/marketing-cms/components/RenderBlocks';
import { LivePreviewListener } from '@/marketing-cms/components/LivePreviewListener';
import { draftMode } from 'next/headers';
import { cmsPageMetadata } from '@/components/marketing/page-meta';
import { getCmsPublicPageBySlug } from '@/lib/cms-public-page';

export const dynamic = 'force-dynamic';

/** Paths owned by product / legacy marketing / system — never treat as CMS pages. */
const RESERVED = new Set([
  'home',
  'admin',
  'api',
  'blog',
  'login',
  'app',
  'platform',
  'onboarding',
  'modules',
  'next',
]);

type Args = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: Args): Promise<Metadata> {
  const { slug } = await params;
  if (RESERVED.has(slug)) return {};
  const page = await getCmsPublicPageBySlug(slug);
  if (!page) return {};
  return cmsPageMetadata(slug, page);
}

export default async function CmsPage({ params }: Args) {
  const { slug } = await params;
  if (RESERVED.has(slug)) notFound();

  const { isEnabled: isDraft } = await draftMode();
  const payload = await getPayload({ config });
  const result = await payload.find({
    collection: 'pages',
    where: {
      slug: { equals: slug },
      ...(isDraft ? {} : { _status: { equals: 'published' } }),
    },
    limit: 1,
    depth: 1,
    draft: isDraft,
    overrideAccess: isDraft,
  });

  const page = result.docs[0];
  if (!page) notFound();

  const blocks = page.layout as { blockType?: string }[] | null;
  const storyFrame = Array.isArray(blocks) && blocks.some((block) => String(block?.blockType || '').startsWith('story'));

  return (
    <SiteShell>
      {isDraft ? <LivePreviewListener /> : null}
      {storyFrame ? (
        <div className="feature-story">
          <RenderBlocks blocks={blocks as never} />
        </div>
      ) : (
        <RenderBlocks blocks={blocks as never} />
      )}
    </SiteShell>
  );
}
