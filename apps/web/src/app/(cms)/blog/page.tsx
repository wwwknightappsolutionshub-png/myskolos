import Link from 'next/link';
import { getPayload } from 'payload';
import config from '@payload-config';
import { SiteShell } from '@/marketing-cms/components/SiteShell';

export const dynamic = 'force-dynamic';

export default async function BlogIndexPage() {
  const payload = await getPayload({ config });
  const posts = await payload.find({
    collection: 'posts',
    where: { _status: { equals: 'published' } },
    sort: '-publishedAt',
    limit: 50,
    depth: 0,
  });

  return (
    <SiteShell>
      <section className="mkt-band">
        <h1>Blog</h1>
        <div className="mkt-post-list">
          {posts.docs.map((post) => (
            <Link className="mkt-post-card" key={post.id} href={`/blog/${post.slug}`}>
              <h2>{post.title}</h2>
              {post.excerpt ? <p>{post.excerpt}</p> : null}
            </Link>
          ))}
          {posts.docs.length === 0 ? <p>No published posts yet.</p> : null}
        </div>
      </section>
    </SiteShell>
  );
}
