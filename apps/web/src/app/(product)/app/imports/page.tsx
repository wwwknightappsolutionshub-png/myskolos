import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { ImportsClient } from './imports-client';

export const dynamic = 'force-dynamic';

export default async function ImportsPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  if (!me.roles.includes('school_admin')) {
    return (
      <SchoolModuleShell title="Imports" purpose="Administrator access is required.">
        <Alert tone="error">CSV and XLSX imports require a school administrator.</Alert>
      </SchoolModuleShell>
    );
  }

  const res = await serverApiFetch('/api/v1/imports');
  if (!res.ok) {
    return <Alert tone="error">Unable to load imports ({res.status}).</Alert>;
  }
  const data = (await res.json()) as { jobs: Array<Record<string, unknown>> };

  return (
    <SchoolModuleShell
      title="Imports"
      purpose="Map and validate student, guardian, or teacher CSV or XLSX, then commit. Imports do not create portal accounts or forge guardian access."
      actions={[
        { href: '/app/staff', label: 'Staff directory' },
        { href: '/app/students', label: 'Students', primary: true },
      ]}
      destinations={[
        { href: '/app/students', label: 'Students', detail: 'Directory after commit' },
        { href: '/app/staff', label: 'Staff', detail: 'Invite or HR profile' },
        { href: '/app/documents', label: 'Documents', detail: 'Scanned files' },
      ]}
    >
      <ImportsClient initialJobs={data.jobs as never} />
    </SchoolModuleShell>
  );
}
