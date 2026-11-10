/**
 * Marketing CMS seed (Approach A — runs inside apps/web).
 * Run: pnpm --filter @myskolos/web seed:marketing
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import {
  homeLayout,
  featuresLayout,
  freeToolsLayout,
  resultsToolLayout,
  feesToolLayout,
  featureDetailLayout,
} from './seedLayouts.ts';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(dirname, '../..');
dotenv.config({ path: path.resolve(webRoot, '.env.local') });
dotenv.config({ path: path.resolve(webRoot, '.env') });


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
      footerLinks: [],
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
    seoTitle: 'MySkolOS — School operations, connected',
    seoDescription: 'MySkolOS helps schools run fees, results, attendance and parent updates in one place.',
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

  const details = [
    {
      slug: 'features-fees',
      title: 'Fees & payments',
      crumb: 'Fees',
      lede: 'Invoices, part payments and balances on one student bill.',
      body: 'Structure fees by class and term, invoice once, record part payments, and keep receipts on the same learner thread so bursars stop reconciling three ledgers.',
    },
    {
      slug: 'features-results',
      title: 'Results & report sheets',
      crumb: 'Results',
      lede: 'CA, exams, totals and release — on purpose.',
      body: 'Capture continuous assessment and exams in one place. Totals follow your school rules. Report sheets release when review is done — not when a spreadsheet cell drifts.',
    },
    {
      slug: 'features-attendance',
      title: 'Attendance',
      crumb: 'Attendance',
      lede: 'The register that stays with the class day.',
      body: 'Teachers mark who is in. Leaders see patterns. Families hear when your school chooses to notify — without a separate attendance spreadsheet.',
    },
    {
      slug: 'features-parents',
      title: 'Parent portal & communication',
      crumb: 'Parents',
      lede: 'Keep families close without group-chat chaos.',
      body: 'Guardians see only their linked children. Announcements go out once. Replies stay on record instead of vanishing in staff phones.',
    },
    {
      slug: 'features-people',
      title: 'Students & staff',
      crumb: 'People',
      lede: 'People, roles and classes on one searchable record.',
      body: 'Enrol learners, assign classes, and give staff only the access their work needs — with exports when the office still needs paper or Excel.',
    },
  ];

  for (const d of details) {
    await upsertPage(payload, {
      title: d.title,
      slug: d.slug,
      layout: featureDetailLayout(d),
    });
  }

  console.log('Phase 2 seed complete.');
  process.exit(0);
}

seed().catch((error) => {
  console.error(error);
  process.exit(1);
});
