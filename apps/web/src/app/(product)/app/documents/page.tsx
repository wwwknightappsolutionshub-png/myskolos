import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { DocumentsClient } from './documents-client';
import './documents-board.css';

export const dynamic = 'force-dynamic';

export default async function DocumentsPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  if (!me.roles.includes('school_admin')) {
    return (
      <SchoolModuleShell title="Documents" purpose="School lead access is required.">
        <Alert tone="error">Secure document management requires a school lead.</Alert>
      </SchoolModuleShell>
    );
  }

  const [res, tmplRes] = await Promise.all([
    serverApiFetch('/api/v1/documents'),
    serverApiFetch('/api/v1/documents/templates'),
  ]);
  if (!res.ok) {
    return <Alert tone="error">Unable to load documents ({res.status}).</Alert>;
  }
  const data = (await res.json()) as { documents: Array<Record<string, unknown>> };
  const templates = tmplRes.ok
    ? ((await tmplRes.json()) as { templates: Array<Record<string, unknown>> }).templates
    : [];

  return (
    <SchoolModuleShell
      title="Documents"
      purpose="Private school vault for PDF, JPEG and PNG, plus letterhead and transcript wording. Uploads stay quarantined until scanning accepts them."
      destinations={[
        { href: '/app/imports', label: 'Imports', detail: 'CSV / XLSX' },
        { href: '/app/staff', label: 'Staff', detail: 'HR records' },
      ]}
    >
      <DocumentsClient initial={data.documents as never} initialTemplates={templates as never} />
    </SchoolModuleShell>
  );
}
