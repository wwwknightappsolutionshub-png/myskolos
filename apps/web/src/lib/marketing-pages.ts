/**
 * Canonical MKT-01 public page inventory (docs/08, Stage 9, MKT-01).
 * School-segment landings and status pages are omitted until unique/ops-backed content exists.
 */

export type MarketingPageDef = {
  path: string;
  title: string;
  description: string;
  /** Include in sitemap.xml */
  sitemap: boolean;
  changeFrequency: 'weekly' | 'monthly' | 'yearly';
  priority: number;
};

export const MARKETING_PAGES: readonly MarketingPageDef[] = [
  {
    path: '/',
    title: 'MySkolOS',
    description:
      'School operations software for Nigerian KG–SSS schools: admissions, academics, fees, portals and database-per-school isolation.',
    sitemap: true,
    changeFrequency: 'weekly',
    priority: 1,
  },
  {
    path: '/modules',
    title: 'Modules',
    description:
      'MySkolOS modules for school setup, admissions, attendance, results, fees, staff, portals, documents and reports — scoped to what is implemented for the first pilot.',
    sitemap: true,
    changeFrequency: 'weekly',
    priority: 0.9,
  },
  {
    path: '/pricing',
    title: 'Pricing',
    description:
      'MySkolOS subscription plans are shown only after the platform owner publishes them. Public paid registration stays off.',
    sitemap: true,
    changeFrequency: 'monthly',
    priority: 0.6,
  },
  {
    path: '/about',
    title: 'About',
    description:
      'About MySkolOS: an original school-management product for Nigerian KG through Senior Secondary schools, with school-local identity and one database per school.',
    sitemap: true,
    changeFrequency: 'monthly',
    priority: 0.7,
  },
  {
    path: '/security',
    title: 'Security',
    description:
      'How MySkolOS approaches tenant isolation, school-local sign-in, MFA, support grants and financial immutability — without unsupported certification claims.',
    sitemap: true,
    changeFrequency: 'monthly',
    priority: 0.8,
  },
  {
    path: '/contact',
    title: 'Contact',
    description:
      'Contact MySkolOS or begin local school onboarding. Outbound message delivery depends on an owner-approved channel.',
    sitemap: true,
    changeFrequency: 'monthly',
    priority: 0.8,
  },
  {
    path: '/resources',
    title: 'Resources',
    description:
      'MySkolOS product resources and documentation notes for school operators. Article library expands as approved content is published.',
    sitemap: true,
    changeFrequency: 'weekly',
    priority: 0.5,
  },
  {
    path: '/privacy',
    title: 'Privacy',
    description:
      'MySkolOS privacy notice published by the platform owner. It is an owner statement, not a regulator certificate.',
    sitemap: true,
    changeFrequency: 'yearly',
    priority: 0.4,
  },
  {
    path: '/data-processing',
    title: 'Data processing',
    description:
      'MySkolOS data-processing notice published by the platform owner. It is an owner statement, not a counsel opinion.',
    sitemap: true,
    changeFrequency: 'yearly',
    priority: 0.4,
  },
  {
    path: '/terms',
    title: 'Terms',
    description:
      'MySkolOS interim terms for use of the public marketing site and local evaluation. Not a production service agreement.',
    sitemap: true,
    changeFrequency: 'yearly',
    priority: 0.4,
  },
] as const;

export function marketingPageByPath(path: string): MarketingPageDef | undefined {
  return MARKETING_PAGES.find((p) => p.path === path);
}

export const MARKETING_NAV = [
  { href: '/modules', label: 'Modules' },
  { href: '/security', label: 'Security' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/resources', label: 'Resources' },
  { href: '/about', label: 'About' },
  { href: '/contact', label: 'Contact' },
] as const;
