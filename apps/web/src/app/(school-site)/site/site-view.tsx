import type { Metadata } from 'next';
import Link from 'next/link';

export type PublicNav = { slug: string; title: string };
export type PublicPage = { slug: string; title: string; body: string; hasCover: boolean };
export type PublicSeo = { siteTitle: string; siteDescription: string; robotsIndex: boolean };
export type PublicSite = {
  schoolName: string;
  seo: PublicSeo;
  nav: PublicNav[];
  pages: PublicPage[];
};
export type PublicSitePage = PublicSite & { page: PublicPage };

export function siteMetadata(seo: PublicSeo, title?: string): Metadata {
  const pageTitle = title ? `${title} · ${seo.siteTitle}` : seo.siteTitle;
  return {
    title: pageTitle,
    description: seo.siteDescription || undefined,
    robots: seo.robotsIndex ? { index: true, follow: true } : { index: false, follow: false },
  };
}

function hrefFor(slug: string): string {
  return slug === 'home' ? '/site' : `/site/${slug}`;
}

export function SitePageView({
  schoolName,
  nav,
  page,
  empty,
  error,
}: {
  schoolName?: string;
  seo?: PublicSeo;
  nav?: PublicNav[];
  page?: PublicPage;
  empty?: boolean;
  error?: string;
}) {
  if (error) {
    return (
      <main className="ms-site">
        <div className="ms-site-empty">
          <p>{error}</p>
        </div>
      </main>
    );
  }
  return (
    <div className="ms-site">
      <header className="ms-site-bar">
        <p className="ms-site-name">{schoolName}</p>
        <nav className="ms-site-nav" aria-label="School pages">
          {(nav ?? []).map((item) => (
            <Link
              key={item.slug}
              href={hrefFor(item.slug)}
              aria-current={page?.slug === item.slug ? 'page' : undefined}
            >
              {item.title}
            </Link>
          ))}
          <Link className="ms-site-login" href="/welcome">
            Sign in
          </Link>
        </nav>
      </header>
      <main className="ms-site-main">
        {empty ? (
          <p>This school has not published any pages yet.</p>
        ) : page ? (
          <>
            {page.hasCover ? (
              <img
                className="ms-site-cover"
                src={`/api/v1/public/website/pages/${page.slug}/cover`}
                alt=""
              />
            ) : null}
            <h1>{page.title}</h1>
            <div dangerouslySetInnerHTML={{ __html: page.body }} />
          </>
        ) : null}
      </main>
    </div>
  );
}
