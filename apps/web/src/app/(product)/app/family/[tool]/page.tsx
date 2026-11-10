import { notFound } from 'next/navigation';
import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { familyToolPage, relatedFamilyToolPages } from '@/lib/family-tools';
import { FamilyToolPanels, type ChildTools } from '../family-tool-panels';

export const dynamic = 'force-dynamic';

export default async function FamilyToolPage({
  params,
  searchParams,
}: {
  params: Promise<{ tool: string }>;
  searchParams: Promise<{ studentId?: string }>;
}) {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const { tool: slug } = await params;
  const query = await searchParams;
  const page = familyToolPage(slug);
  if (!page) notFound();

  const homeRes = await serverApiFetch('/api/v1/portal/family-home');
  if (!homeRes.ok) {
    return (
      <SchoolModuleShell title={page.label} compact>
        <Alert tone="error">
          This account has no linked child on this school host, or the family board could not load.
        </Alert>
      </SchoolModuleShell>
    );
  }
  const home = (await homeRes.json()) as {
    children: Array<{
      id: string;
      admissionNumber: string;
      givenName: string;
      familyName: string;
      className: string | null;
    }>;
  };
  if (home.children.length === 0) {
    return (
      <SchoolModuleShell title={page.label} compact>
        <Alert>No students are linked to this account.</Alert>
      </SchoolModuleShell>
    );
  }

  const requested = query.studentId?.trim();
  const child =
    home.children.find((row) => row.id === requested) ?? home.children[0];
  const toolsRes = await serverApiFetch(`/api/v1/portal/children/${child.id}/tools`);
  if (!toolsRes.ok) {
    return (
      <SchoolModuleShell title={page.label} compact>
        <Alert tone="error">
          This student is not linked to the signed-in account, or the tool is not available.
        </Alert>
      </SchoolModuleShell>
    );
  }
  const payload = (await toolsRes.json()) as { tools: ChildTools };

  return (
    <SchoolModuleShell
      title={page.label}
      compact
      actions={[{ href: '/app/portal', label: 'Dashboard', primary: true }]}
      destinations={[
        {
          href: `/app/portal/children/${child.id}`,
          label: 'Child record',
          detail: `${child.givenName} ${child.familyName}`,
        },
        ...relatedFamilyToolPages(page.slug).map((row) => ({
          href: `/app/family/${row.slug}?studentId=${child.id}`,
          label: row.label,
          detail: row.detail,
          icon: row.icon,
        })),
      ]}
    >
      {home.children.length > 1 ? (
        <nav className="ms-family-switch" aria-label="Linked children">
          {home.children.map((row) => (
            <a
              key={row.id}
              href={`/app/family/${page.slug}?studentId=${row.id}`}
              className={row.id === child.id ? 'is-active' : undefined}
            >
              {row.givenName} {row.familyName}
              <span>{row.admissionNumber}</span>
            </a>
          ))}
        </nav>
      ) : (
        <p className="ms-fam-identity">
          {child.givenName} {child.familyName}
          {child.className ? ` · ${child.className}` : ''} · {child.admissionNumber}
        </p>
      )}
      <FamilyToolPanels
        tools={payload.tools}
        studentId={child.id}
        studentName={`${child.givenName} ${child.familyName}`.trim()}
        panels={page.panels}
      />
    </SchoolModuleShell>
  );
}
