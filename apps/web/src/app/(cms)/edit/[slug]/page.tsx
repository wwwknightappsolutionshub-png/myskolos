import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import config from '@payload-config';
import { getPayload } from 'payload';
import { marketingCmsAdminPath } from '@/lib/marketing-cms-admin-path';
import { VisualEditor } from './visual-editor';

export const dynamic = 'force-dynamic';

export default async function VisualEditPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const payload = await getPayload({ config });
  const { user } = await payload.auth({ headers: await headers() });
  if (!user) {
    redirect(
      `${marketingCmsAdminPath('/login')}?redirect=${encodeURIComponent(`/edit/${slug}`)}`,
    );
  }

  const pages = await payload.find({
    collection: 'pages',
    depth: 0,
    limit: 100,
    overrideAccess: false,
    user,
    sort: 'title',
  });
  const page = pages.docs.find((row) => row.slug === slug);
  if (!page) notFound();

  const pricePlans = await payload.find({
    collection: 'price-plans',
    depth: 0,
    draft: true,
    limit: 20,
    overrideAccess: false,
    sort: 'code',
    user,
  });

  return (
    <VisualEditor
      pageId={String(page.id)}
      slug={slug}
      title={String(page.title || slug)}
      layout={(page.layout as unknown[]) || []}
      pages={pages.docs.map((row) => ({ slug: String(row.slug), title: String(row.title || row.slug) }))}
      pricePlans={pricePlans.docs.map((plan) => ({
        id: String(plan.id),
        name: String(plan.name || ''),
        currency: String(plan.currency || 'NGN'),
        termAmountKobo: Number(plan.termAmountKobo || 0),
        yearAmountKobo: Number(plan.yearAmountKobo || 0),
        studentCap: Number(plan.studentCap || 0),
        includedLines: Array.isArray(plan.includedLines)
          ? plan.includedLines.map((line) => ({
              text: String((line as { text?: string }).text || ''),
              missing: Boolean((line as { missing?: boolean }).missing),
            }))
          : [],
      }))}
    />
  );
}
