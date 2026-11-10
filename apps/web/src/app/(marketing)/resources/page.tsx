import Link from 'next/link';
import { MarketingShell } from '../../../components/marketing/MarketingShell';
import { marketingMetadata } from '../../../components/marketing/page-meta';

export const metadata = marketingMetadata('/resources');

const RESOURCES = [
  {
    title: 'Modules overview',
    href: '/modules',
    blurb: 'What is implemented in the first-pilot product surface.',
  },
  {
    title: 'Security overview',
    href: '/security',
    blurb:
      'Tenant isolation, MFA, support grants and financial immutability — without fake certifications.',
  },
  {
    title: 'Privacy notice',
    href: '/privacy',
    blurb:
      'How the public marketing site treats information, and OD-12 limits on live school data.',
  },
  {
    title: 'School onboarding',
    href: '/onboarding',
    blurb: 'Provision a local evaluation school with synthetic data.',
  },
] as const;

export default function ResourcesPage() {
  return (
    <MarketingShell activePath="/resources">
      <header className="mkt-page-hero">
        <p className="mkt-kicker">Library</p>
        <h1 className="mkt-display">Resources</h1>
        <p className="mkt-lede">
          Approved long-form articles are not published yet. This index links to truthful product
          pages already on the marketing site. No fabricated case studies or partner blogs.
        </p>
      </header>
      <section className="mkt-section" aria-labelledby="resources-heading">
        <h2 id="resources-heading">Available now</h2>
        <ul className="mkt-module-list">
          {RESOURCES.map((r) => (
            <li key={r.href}>
              <h3>
                <Link href={r.href}>{r.title}</Link>
              </h3>
              <p>{r.blurb}</p>
            </li>
          ))}
        </ul>
        <p className="mkt-status">
          Article publishing workflow: not started (content approval pending).
        </p>
      </section>
    </MarketingShell>
  );
}
