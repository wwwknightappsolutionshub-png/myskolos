/** Current on-screen copy for the older public pages. Do not rewrite during the CMS move. */

export const aboutLayout = [
  {
    blockType: 'pageHero',
    title: 'About MySkolOS',
    breadcrumbLabel: 'About',
    lede: 'MySkolOS is an original school-management product aimed at Nigerian schools from Kindergarten through Senior Secondary School.',
  },
  {
    blockType: 'textSection',
    anchorId: 'about-intent',
    heading: 'Intent',
    paragraphs: [
      {
        text: 'The product focuses on school operations that schools actually run: structure, admissions, teaching, results, fees, staff, communication, and portals, with tenant isolation treated as a first-order requirement (one school, one PostgreSQL database).',
      },
      {
        text: 'Reference screenshots from other products are inspiration only. MySkolOS uses its own brand palette, information architecture and copy. No customer logos, testimonials or school counts are fabricated here.',
      },
      {
        text: 'The project is under active local development. A production deployment and service-level commitments have not been established.',
      },
    ],
    links: [
      { label: 'Browse modules', href: '/modules' },
      { label: 'Security', href: '/security' },
      { label: 'Contact', href: '/contact' },
    ],
  },
];

export const contactLayout = [
  {
    blockType: 'pageHero',
    title: 'Contact',
    breadcrumbLabel: 'Contact',
    lede: 'Start a local school evaluation, or leave an inquiry for the operator inbox. Email/SMS delivery to an external mailbox is not configured by default and is not claimed here.',
  },
  {
    blockType: 'textSection',
    anchorId: 'start-heading',
    heading: 'Fastest path',
    paragraphs: [
      {
        text: 'Provision a synthetic school on a local host. Live pupil data remains out of scope until privacy/legal gates pass.',
      },
    ],
    buttons: [
      { label: 'Begin school setup', href: '/onboarding', variant: 'primary' },
      { label: 'Sign in', href: '/welcome', variant: 'secondary' },
    ],
  },
  {
    blockType: 'textSection',
    anchorId: 'inquiry-heading',
    heading: 'Operator inquiry',
    embed: 'contactForm',
  },
];

export const securityLayout = [
  {
    blockType: 'pageHero',
    title: 'Security posture',
    breadcrumbLabel: 'Security',
    lede: 'This page describes controls that exist in the product design and local implementation. It is not a certification, penetration-test report or legal compliance claim.',
  },
  {
    blockType: 'textSection',
    anchorId: 'controls-heading',
    heading: 'Controls we implement',
    bullets: [
      {
        text: 'Database-per-school isolation. School records live in that school’s database; the control plane holds lifecycle metadata, not a shared school-data schema.',
      },
      {
        text: 'School-local identity. Credentials and sessions are per school host; the same email may exist independently in different schools without a global identity index.',
      },
      {
        text: 'Mandatory MFA. School and platform administrator sign-in require MFA after password verification.',
      },
      {
        text: 'CSRF and host binding. Mutating requests require CSRF; tenant resolution does not trust client-supplied database names or forged tenant headers.',
      },
      {
        text: 'Support access. Platform operators do not automatically see school records; explicit, time-limited support grants apply.',
      },
      {
        text: 'Financial immutability. Posted payments are not silently edited; discounts freeze at invoice issue; refunds are staff-recorded and audited separately from reversals.',
      },
      {
        text: 'Private files. Uploads quarantine and scan before publication; secrets stay out of client bundles.',
      },
    ],
  },
  {
    blockType: 'textSection',
    anchorId: 'limits-heading',
    heading: 'Limits and open work',
    bullets: [
      { text: 'Production domain, cookie and TLS strategy remain open (OD-07).' },
      { text: 'Live-data privacy/legal duties remain open (OD-12); evaluation uses synthetic data.' },
      { text: 'No claim of completed external security audit or certification is made here.' },
      {
        text: 'Contabo off-host backup and RPO/RTO targets are engineering goals. They are not proven and not an SLA.',
      },
      { text: 'No uptime percentage, ISO/SOC, or NDPA certification claim is made on this page.' },
    ],
    buttons: [
      { label: 'Contact', href: '/contact', variant: 'primary' },
      { label: 'Privacy notice', href: '/privacy', variant: 'secondary' },
    ],
  },
];

export const resourcesLayout = [
  {
    blockType: 'pageHero',
    title: 'Resources',
    breadcrumbLabel: 'Resources',
    lede: 'Approved long-form articles are not published yet. This index links to truthful product pages already on the marketing site. No fabricated case studies or partner blogs.',
  },
  {
    blockType: 'textSection',
    anchorId: 'resources-heading',
    heading: 'Available now',
    cards: [
      {
        title: 'Modules overview',
        href: '/modules',
        body: 'What is implemented in the first-pilot product surface.',
      },
      {
        title: 'Security overview',
        href: '/security',
        body: 'Tenant isolation, MFA, support grants, and financial immutability, without fake certifications.',
      },
      {
        title: 'Privacy notice',
        href: '/privacy',
        body: 'How the public marketing site treats information, and OD-12 limits on live school data.',
      },
      {
        title: 'School onboarding',
        href: '/onboarding',
        body: 'Provision a local evaluation school with synthetic data.',
      },
    ],
    note: 'Article publishing workflow: not started (content approval pending).',
  },
];

export const termsLayout = [
  {
    blockType: 'pageHero',
    title: 'Terms of use',
    breadcrumbLabel: 'Terms',
    lede: 'Interim terms for browsing the public marketing site and running local evaluation onboarding. Not a production SaaS agreement.',
  },
  {
    blockType: 'textSection',
    anchorId: 'terms-body',
    heading: 'Evaluation use',
    bullets: [
      {
        text: 'The software and documentation are provided for evaluation and development. Production readiness has not been declared.',
      },
      {
        text: 'Do not upload live pupil, guardian, staff or financial records into evaluation environments while OD-12 remains open.',
      },
      {
        text: 'Do not attempt to access another school’s tenant, bypass authentication, or probe systems beyond authorised testing.',
      },
      {
        text: 'Marketing claims on this site are limited to implemented capabilities. Deferred modules are labelled as such.',
      },
      {
        text: 'Published pricing and commercial contracts are not offered on this site until OD-18 / OD-20 are resolved.',
      },
    ],
    links: [
      { label: 'Privacy', href: '/privacy' },
      { label: 'Security', href: '/security' },
      { label: 'Contact', href: '/contact' },
    ],
  },
];

export const privacyLayout = [
  {
    blockType: 'textSection',
    anchorId: 'privacy-body',
    heading: 'Privacy',
    embed: 'privacyNotice',
  },
];

export const dataProcessingLayout = [
  {
    blockType: 'textSection',
    anchorId: 'dpa-body',
    heading: 'Data processing',
    embed: 'dataProcessingNotice',
  },
];

export const pricingPageLayout = [
  {
    blockType: 'pageHero',
    title: 'Pricing',
    breadcrumbLabel: 'Pricing',
  },
  {
    blockType: 'textSection',
    anchorId: 'pricing-status',
    heading: 'Published plans',
    embed: 'publishedPlans',
  },
];
