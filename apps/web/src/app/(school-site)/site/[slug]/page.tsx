import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SitePageView, siteMetadata } from '../site-view';
import { loadPublicSitePage } from '../site-data';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const page = await loadPublicSitePage(slug);
  if (!page.ok) return { robots: { index: false, follow: false }, title: 'School website' };
  return siteMetadata(page.website.seo, page.website.page.title);
}

export default async function SchoolSiteSlugPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (slug === 'home') {
    notFound();
  }
  const page = await loadPublicSitePage(slug);
  if (!page.ok) {
    if (page.status === 404 || page.status === 403) notFound();
    return <SitePageView error={page.error} />;
  }
  return (
    <SitePageView
      schoolName={page.website.schoolName}
      seo={page.website.seo}
      nav={page.website.nav}
      page={page.website.page}
    />
  );
}
