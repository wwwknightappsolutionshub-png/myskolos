import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { GuardiansClient } from './guardians-client';

export const dynamic = 'force-dynamic';

export default async function GuardiansPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;

  const canEdit = me.roles.includes('school_admin');
  if (!canEdit) {
    return (
      <SchoolModuleShell title="Parents & guardians" purpose="Administrator access is required.">
        <Alert tone="error">School administrator access is required for the guardian directory.</Alert>
      </SchoolModuleShell>
    );
  }

  const res = await serverApiFetch('/api/v1/school/guardians');
  if (!res.ok) {
    return <Alert tone="error">Unable to load guardians ({res.status}).</Alert>;
  }
  const payload = (await res.json()) as {
    guardians: Array<{
      id: string;
      givenName: string;
      familyName: string;
      email: string | null;
      phone: string | null;
      verificationState: string;
      linkedStudentCount: number;
    }>;
    total: number;
  };

  return (
    <SchoolModuleShell
      title="Parents & guardians"
      purpose="School-local guardian records and student links. Portal access requires an explicit link — matching email alone is never enough."
      actions={[{ href: '/app/students', label: 'Students', primary: true }]}
      destinations={[
        { href: '/app/students', label: 'Students', detail: 'Create links here' },
        { href: '/app/admissions', label: 'Admissions', detail: 'Applications' },
        { href: '/app/portal', label: 'Portal', detail: 'Guardian view' },
        { href: '/app/announcements', label: 'Notices', detail: 'Family messages' },
      ]}
    >
      <GuardiansClient canEdit={canEdit} initial={payload} />
    </SchoolModuleShell>
  );
}
