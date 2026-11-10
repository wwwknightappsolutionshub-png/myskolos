import { getPayload } from 'payload';
import config from '@payload-config';
import { notFound } from 'next/navigation';
import { RichText as LexicalRichText } from '@payloadcms/richtext-lexical/react';
import { SiteShell } from '@/marketing-cms/components/SiteShell';
import { LivePreviewListener } from '@/marketing-cms/components/LivePreviewListener';
import { draftMode } from 'next/headers';

export const dynamic = 'force-dynamic';

type Args = {
  params: Promise<{ slug: string }>;
};

export default async function BlogPostPage({ params }: Args) {
  const { slug } = await params;
  const { isEnabled: isDraft } = await draftMode();
  const payload = await getPayload({ config });
  const result = await payload.find({
    collection: 'posts',
    where: {
      slug: { equals: slug },
      ...(isDraft ? {} : { _status: { equals: 'published' } }),
    },
    limit: 1,
    depth: 1,
    draft: isDraft,
    overrideAccess: isDraft,
  });

  const post = result.docs[0];
  if (!post) notFound();

  return (
    <SiteShell>
      {isDraft ? <LivePreviewListener /> : null}
      <article className="mkt-post">
        <h1>{post.title}</h1>
        {post.excerpt ? <p className="mkt-lede" style={{ color: '#4b5178' }}>{post.excerpt}</p> : null}
        {post.body ? <LexicalRichText data={post.body as never} /> : null}
      </article>
    </SiteShell>
  );
}
