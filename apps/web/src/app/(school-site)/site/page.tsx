import type { Metadata } from 'next';
import { SitePageView, siteMetadata } from './site-view';
import { loadPublicSite, loadPublicSitePage } from './site-data';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const data = await loadPublicSite();
  if (!data.ok) return { robots: { index: false, follow: false }, title: 'School website' };
  return siteMetadata(data.website.seo);
}

export default async function SchoolSiteHomePage() {
  const data = await loadPublicSite();
  if (!data.ok) return <SitePageView error={data.error} />;
  const home = data.website.pages.find((p) => p.slug === 'home');
  if (!home) {
    return (
      <SitePageView
        schoolName={data.website.schoolName}
        seo={data.website.seo}
        nav={data.website.nav}
        empty
      />
    );
  }
  const page = await loadPublicSitePage('home');
  if (!page.ok) return <SitePageView error={page.error} />;
  return (
    <SitePageView
      schoolName={page.website.schoolName}
      seo={page.website.seo}
      nav={page.website.nav}
      page={page.website.page}
    />
  );
}
