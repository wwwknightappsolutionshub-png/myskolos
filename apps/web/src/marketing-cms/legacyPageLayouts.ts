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
        text: 'MySkolOS is offered as a hosted school platform. Schools onboard with our team; commercial terms are agreed during setup.',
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
    lede: 'Talk with our team about onboarding your school or ask a product question.',
  },
  {
    blockType: 'textSection',
    anchorId: 'inquiry-heading',
    heading: 'Get in touch',
    embed: 'contactForm',
  },
];

export const securityLayout = [
  {
    blockType: 'pageHero',
    title: 'Security posture',
    breadcrumbLabel: 'Security',
    lede: 'How MySkolOS protects school data and access. This overview supports your security review — it is not a third-party certification.',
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
    heading: 'Transparency',
    bullets: [
      {
        text: 'We design for tenant isolation, audited access, and fail-closed behaviour when something is unknown.',
      },
      {
        text: 'Schools work with our team on onboarding and privacy before importing live pupil data.',
      },
      {
        text: 'We do not display ISO, SOC, or regulator certification badges here; ask us for current review materials.',
      },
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
    lede: 'Product guides and articles for school leaders. Explore modules, security, and privacy on MySkolOS.',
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
        title: 'Operator contact',
        href: '/contact',
        body: 'Contact our team for onboarding and product questions.',
      },
    ],
    note: 'New articles are added here as they are published.',
  },
];

export const termsLayout = [
  {
    blockType: 'pageHero',
    title: 'Terms of use',
    breadcrumbLabel: 'Terms',
    lede: 'Terms for browsing myskolos.com and joining early access. Your school’s service agreement is provided during onboarding.',
  },
  {
    blockType: 'textSection',
    anchorId: 'terms-body',
    heading: 'Using this site',
    bullets: [
      {
        text: 'Use the marketing site and signup forms lawfully. Do not misuse contact forms or attempt to disrupt the service.',
      },
      {
        text: 'Do not attempt to access another school’s tenant, bypass authentication, or probe systems without authorisation.',
      },
      {
        text: 'Feature descriptions reflect the current product. If a capability needs setup, we say so clearly in the app.',
      },
      {
        text: 'Published pricing is indicative; your operator confirms plans and contracts when you onboard.',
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
