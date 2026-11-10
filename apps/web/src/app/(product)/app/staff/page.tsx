import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { StaffClient } from './staff-client';

export const dynamic = 'force-dynamic';

export default async function StaffPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  if (!me.roles.includes('school_admin')) {
    return (
      <SchoolModuleShell title="Staff" purpose="Administrator access is required.">
        <Alert tone="error">
          The staff directory requires a school administrator. HR administrator is not implemented.
        </Alert>
      </SchoolModuleShell>
    );
  }
  const res = await serverApiFetch('/api/v1/staff');
  if (!res.ok) {
    return <Alert tone="error">Unable to load the staff directory.</Alert>;
  }
  const payload = (await res.json()) as {
    staff: Array<Record<string, unknown>>;
    teacherAccounts: Array<Record<string, unknown>>;
    members?: Array<Record<string, unknown>>;
    inviteRoles?: Array<Record<string, unknown>>;
  };
  return (
    <SchoolModuleShell
      title="Staff"
      purpose="Teachers and administrators in your school. Invite one person directly, or add an HR-only profile. Bulk student and teacher CSV/XLSX is on the import desk."
      destinations={[
        { href: '/app/users', label: 'School users', detail: 'Logins and MFA' },
        { href: '/app/payroll', label: 'Payroll', detail: 'Draft runs' },
        { href: '/app/assignments', label: 'Assignments', detail: 'Form & subject teachers' },
        { href: '/app/imports', label: 'Imports', detail: 'CSV / XLSX' },
      ]}
    >
      <StaffClient
        staff={payload.staff as never}
        teacherAccounts={payload.teacherAccounts as never}
        members={(payload.members ?? []) as never}
        inviteRoles={(payload.inviteRoles ?? []) as never}
      />
    </SchoolModuleShell>
  );
}
