import React, { type ReactNode } from 'react';
import { BrandMark } from '@myskolos/ui';
import { getPayload } from 'payload';
import config from '@payload-config';
import { NavToggleClient } from './interactive/NavToggleClient';
import { SectionRiseClient } from './interactive/SectionRiseClient';

type PublishedLogo = { mediaPath: string; altText: string };
type PublishedQuote = { quote: string; attribution: string; roleLabel: string };

/** Legal + product footer row when CMS global footerLinks is empty (browser E2E expects these). */
const DEFAULT_FOOTER_LINKS = [
  { label: 'Modules', href: '/modules' },
  { label: 'Security', href: '/security' },
  { label: 'Pricing', href: '/pricing' },
  { label: 'Resources', href: '/resources' },
  { label: 'About', href: '/about' },
  { label: 'Contact', href: '/contact' },
  { label: 'Privacy', href: '/privacy' },
  { label: 'Data processing', href: '/data-processing' },
  { label: 'Terms', href: '/terms' },
] as const;

function resolveFooterLinks(cmsLinks: unknown) {
  const cms = Array.isArray(cmsLinks)
    ? cmsLinks.filter(
        (item): item is { label: string; href: string } =>
          Boolean(
            item &&
              typeof item === 'object' &&
              'href' in item &&
              'label' in item &&
              item.href &&
              item.label,
          ),
      )
    : [];
  const byHref = new Map(
    DEFAULT_FOOTER_LINKS.map((link) => [link.href, { label: link.label, href: link.href }]),
  );
  for (const item of cms) {
    const labelKey = item.label.trim().toLowerCase();
    const canonical = DEFAULT_FOOTER_LINKS.find((l) => l.label.toLowerCase() === labelKey);
    if (canonical && item.href.includes('#') && canonical.href !== item.href) {
      continue;
    }
    byHref.set(item.href, { label: item.label, href: item.href });
  }
  const byLabel = new Map<string, { label: string; href: string }>();
  for (const link of byHref.values()) {
    const key = link.label.trim().toLowerCase();
    const prev = byLabel.get(key);
    if (!prev || footerHrefRank(link.href) < footerHrefRank(prev.href)) {
      byLabel.set(key, link);
    }
  }
  return [...byLabel.values()];
}

function footerHrefRank(href: string): number {
  if (href === '/pricing') return 0;
  if (href.includes('#')) return 20;
  return 10;
}

async function publishedMarketing(): Promise<{ logo: PublishedLogo | null; quotes: PublishedQuote[] }> {
  const base = process.env.API_INTERNAL_URL || 'http://127.0.0.1:4000';
  try {
    const res = await fetch(`${base}/api/v1/public/marketing`, { cache: 'no-store' });
    if (!res.ok) return { logo: null, quotes: [] };
    const body = (await res.json()) as {
      brand?: Array<{ slot?: string; mediaPath?: string; altText?: string }>;
      testimonials?: PublishedQuote[];
    };
    const row = body.brand?.find((item) => item.slot === 'primary_logo' && item.mediaPath?.startsWith('/'));
    return {
      logo: row?.mediaPath ? { mediaPath: row.mediaPath, altText: row.altText || 'MySkolOS' } : null,
      quotes: Array.isArray(body.testimonials) ? body.testimonials : [],
    };
  } catch {
    return { logo: null, quotes: [] };
  }
}

function PublicMark({ logo }: { logo: PublishedLogo | null }) {
  if (!logo) {
    return (
      <span className="brand-mark" aria-hidden="true">
        <BrandMark size={32} />
      </span>
    );
  }
  return <img className="brand-mark" src={logo.mediaPath} alt={logo.altText} width={32} height={32} />;
}

export async function SiteShell({
  children,
  quiet = false,
}: {
  children: ReactNode;
  /** Brand and copyright only. Used by the offline page. */
  quiet?: boolean;
}) {
  const payload = await getPayload({ config });
  const site = await payload.findGlobal({
    slug: 'site',
    depth: 0,
  });

  const nav = Array.isArray(site.nav) ? site.nav : [];
  const footerModules = Array.isArray(site.footerModules) ? site.footerModules : [];
  const footerLinks = resolveFooterLinks(site.footerLinks);
  const year = new Date().getFullYear();
  const siteName = site.siteName || 'MySkolOS';
  const marketing = await publishedMarketing();

  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      {!quiet && site.topbar ? (
        <div className="topbar" role="note">
          {site.topbar}
        </div>
      ) : null}
      <header className="site-header">
        <div className="site-header-inner">
          <a className="brand" href="/">
            <PublicMark logo={marketing.logo} />
            <span className="brand-name">{siteName}</span>
          </a>
          {quiet ? null : <NavToggleClient links={nav} />}
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <SectionRiseClient>{children}</SectionRiseClient>
      </main>
      <footer className={quiet ? 'site-footer site-footer--quiet' : 'site-footer'}>
        <div className="footer-inner">
          <div className="footer-top">
            <a className="brand brand-on-dark" href="/">
              <PublicMark logo={marketing.logo} />
              <span className="brand-name">{siteName}</span>
            </a>
            {!quiet && footerLinks.length ? (
              <nav className="footer-nav" aria-label="Footer">
                {footerLinks.map((item, index) =>
                  item?.href && item?.label ? (
                    <a key={`${item.href}-${index}`} href={item.href}>
                      {item.label}
                    </a>
                  ) : null,
                )}
              </nav>
            ) : null}
            {!quiet && footerModules.length ? (
              <nav className="footer-modules" aria-label="Product areas">
                {footerModules.map((item, index) =>
                  item?.href && item?.label ? (
                    <a key={`${item.href}-${index}`} href={item.href}>
                      {item.label}
                    </a>
                  ) : null,
                )}
              </nav>
            ) : null}
          </div>
          {marketing.quotes.length ? (
            <section aria-label="Published testimonials">
              <ul>
                {marketing.quotes.map((row) => (
                  <li key={`${row.attribution}-${row.quote.slice(0, 24)}`}>
                    <q>{row.quote}</q> {row.attribution}
                    {row.roleLabel ? `, ${row.roleLabel}` : ''}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <div className="footer-bottom">
            <p className="footer-copy">
              © {year} {siteName}
              {site.footerNote ? ` · ${site.footerNote}` : ''}
            </p>
          </div>
        </div>
      </footer>
    </>
  );
}
