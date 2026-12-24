/**
 * Marketing CMS seed (Approach A — runs inside apps/web).
 * Run: pnpm --filter @myskolos/web seed:marketing
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const require = createRequire(import.meta.url);
const nextEnv = require('@next/env') as {
  loadEnvConfig: (dir: string, dev?: boolean) => unknown;
};
const { loadEnvConfig } = nextEnv;
import {
  homeLayout,
  featuresLayout,
  freeToolsLayout,
  resultsToolLayout,
  feesToolLayout,
} from './seedLayouts.ts';
import { featureStories, featureStoryLayout } from './components/featureStories.ts';
import { seedPricePlans } from './seedPricePlans.ts';
import {
  aboutLayout,
  contactLayout,
  securityLayout,
  resourcesLayout,
  termsLayout,
  privacyLayout,
  dataProcessingLayout,
  pricingPageLayout,
} from './legacyPageLayouts.ts';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(dirname, '../..');
dotenv.config({ path: path.resolve(webRoot, '.env.local') });
dotenv.config({ path: path.resolve(webRoot, '.env') });

/**
 * Payload's bin/loadEnv expects a CJS default export on @next/env; tsx can leave it undefined.
 * Pre-seed the require cache before any `import('payload')` (Docker seed:marketing / CLI).
 */
function patchNextEnvModuleForPayload(): void {
  let resolved: string;
  try {
    resolved = require.resolve('@next/env');
  } catch {
    return;
  }
  const payloadEnvInterop = { ...nextEnv, loadEnvConfig, default: nextEnv };
  const existing = require.cache[resolved];
  require.cache[resolved] = {
    id: resolved,
    filename: resolved,
    loaded: true,
    exports: payloadEnvInterop,
    children: existing?.children ?? [],
    paths: existing?.paths ?? [],
  } as NodeJS.Module;
}

patchNextEnvModuleForPayload();

function loadNextRuntimeEnv(projectDir: string): void {
  loadEnvConfig(projectDir);
  if (!process.env.MARKETING_DATABASE_URL) {
    throw new Error('MARKETING_DATABASE_URL is required to seed the marketing CMS');
  }
}

async function upsertPage(
  payload: Awaited<ReturnType<typeof import('payload').getPayload>>,
  data: {
    title: string;
    slug: string;
    excerpt?: string;
    layout: unknown[];
    seoTitle?: string;
    seoDescription?: string;
  },
) {
  const existing = await payload.find({
    collection: 'pages',
    where: { slug: { equals: data.slug } },
    limit: 1,
    draft: true,
  });

  if (!existing.docs.length) {
    await payload.create({
      collection: 'pages',
      data: {
        ...data,
        _status: 'published',
      },
    });
    console.log(`Created page: ${data.slug}`);
    return;
  }

  await payload.update({
    collection: 'pages',
    id: existing.docs[0].id,
    data: {
      title: data.title,
      excerpt: data.excerpt,
      layout: data.layout,
      seoTitle: data.seoTitle,
      seoDescription: data.seoDescription,
      _status: 'published',
    },
  });
  console.log(`Updated page: ${data.slug}`);
}

async function seed() {
  loadNextRuntimeEnv(webRoot);
  const { getPayload } = await import('payload');
  const { default: config } = await import('./payload.config.ts');

  const email = process.env.MARKETING_ADMIN_EMAIL || 'marketing-admin@example.com';
  const password = process.env.MARKETING_ADMIN_PASSWORD || 'local_marketing_admin_change_me';

  const payload = await getPayload({ config });

  const existingUsers = await payload.find({
    collection: 'users',
    where: { email: { equals: email } },
    limit: 1,
  });

  if (!existingUsers.docs.length) {
    await payload.create({
      collection: 'users',
      data: { email, password, name: 'Marketing Admin' },
    });
    console.log(`Created admin user: ${email}`);
  } else {
    console.log(`Admin user already exists: ${email}`);
  }

  await payload.updateGlobal({
    slug: 'site',
    data: {
      siteName: 'MySkolOS',
      topbar: 'More of your school, connected. Admissions, fees, homework and everyday operations.',
      nav: [
        { label: 'Features', href: '/features' },
        { label: 'How it works', href: '/#how' },
        { label: 'Pricing', href: '/#pricing' },
        { label: 'Free tools', href: '/free-tools' },
        { label: 'FAQ', href: '/#faq' },
        { label: 'Get started', href: '/#join' },
      ],
      footerLinks: [
        { label: 'Modules', href: '/modules' },
        { label: 'Security', href: '/security' },
        { label: 'Pricing', href: '/pricing' },
        { label: 'Resources', href: '/resources' },
        { label: 'About', href: '/about' },
        { label: 'Contact', href: '/contact' },
        { label: 'Privacy', href: '/privacy' },
        { label: 'Data processing', href: '/data-processing' },
        { label: 'Terms', href: '/terms' },
      ],
      footerModules: [
        { label: 'Fees & payments', href: '/features-fees' },
        { label: 'Results & report sheets', href: '/features-results' },
        { label: 'Attendance', href: '/features-attendance' },
        { label: 'Parent portal', href: '/features-parents' },
        { label: 'Students & staff', href: '/features-people' },
      ],
      footerNote: 'Built for schools that want one clear record',
      footerFine: '',
    },
  });
  console.log('Updated site globals');

  await upsertPage(payload, {
    title: 'Home',
    slug: 'home',
    excerpt: 'MySkolOS marketing home',
    layout: homeLayout,
    seoTitle: 'MySkolOS | School management software for Nigerian schools',
    seoDescription:
      'School ERP for KG–SSS: admissions, bursary and fees, report cards, attendance, staff roles, and parent portal — one database per school.',
  });

  await upsertPage(payload, {
    title: 'Features',
    slug: 'features',
    excerpt: 'Feature catalogue',
    layout: featuresLayout,
  });

  await upsertPage(payload, {
    title: 'Free tools',
    slug: 'free-tools',
    excerpt: 'Browser-only school calculators',
    layout: freeToolsLayout,
  });

  await upsertPage(payload, {
    title: 'Student result calculator',
    slug: 'free-tools-results',
    layout: resultsToolLayout,
  });

  await upsertPage(payload, {
    title: 'School fees calculator',
    slug: 'free-tools-fees',
    layout: feesToolLayout,
  });

  for (const [slug, story] of Object.entries(featureStories)) {
    await upsertPage(payload, {
      title: story.title,
      slug,
      layout: featureStoryLayout(story),
    });
  }

  const legacyPages = [
    { title: 'About MySkolOS', slug: 'about', layout: aboutLayout },
    { title: 'Contact', slug: 'contact', layout: contactLayout },
    { title: 'Security posture', slug: 'security', layout: securityLayout },
    { title: 'Resources', slug: 'resources', layout: resourcesLayout },
    { title: 'Terms of use', slug: 'terms', layout: termsLayout },
    { title: 'Privacy', slug: 'privacy', layout: privacyLayout },
    { title: 'Data processing', slug: 'data-processing', layout: dataProcessingLayout },
    { title: 'Pricing', slug: 'pricing', layout: pricingPageLayout },
  ];

  for (const page of legacyPages) {
    await upsertPage(payload, page);
  }

  const prices = await seedPricePlans(payload);
  console.log('Price plans', prices);

  console.log('Phase 2 seed complete.');
  process.exit(0);
}

seed().catch((error) => {
  console.error(error);
  process.exit(1);
});
