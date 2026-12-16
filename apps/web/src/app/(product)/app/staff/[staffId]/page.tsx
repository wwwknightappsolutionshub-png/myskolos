import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { StaffDetailClient } from './staff-detail-client';
import '../staff-board.css';

export const dynamic = 'force-dynamic';

export default async function StaffDetailPage({
  params,
}: {
  params: Promise<{ staffId: string }>;
}) {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  if (!me.roles.includes('school_admin')) {
    return (
      <SchoolModuleShell title="Staff" purpose="School lead access is required.">
        <Alert tone="error">School administrator access is required.</Alert>
      </SchoolModuleShell>
    );
  }
  const { staffId } = await params;
  const res = await serverApiFetch(`/api/v1/staff/${staffId}`);
  if (!res.ok) {
    return (
      <SchoolModuleShell title="Staff" purpose="Profile was not found in this school.">
        <Alert tone="error">Staff profile was not found in this school.</Alert>
      </SchoolModuleShell>
    );
  }
  const payload = (await res.json()) as {
    staff: Record<string, unknown>;
    payItems: Array<Record<string, unknown>>;
    formTeacherAssignments: Array<Record<string, unknown>>;
    teachingAssignments: Array<Record<string, unknown>>;
  };
  const name = `${String(payload.staff.givenName)} ${String(payload.staff.familyName)}`.trim();
  return (
    <SchoolModuleShell
      title={name}
      purpose="Staff number, specialty and payroll items are maintained here after invitation or HR create."
      actions={[{ href: '/app/staff', label: 'Back to staff' }]}
    >
      <StaffDetailClient
        staff={payload.staff as never}
        payItems={payload.payItems as never}
        formTeacherAssignments={payload.formTeacherAssignments as never}
        teachingAssignments={payload.teachingAssignments as never}
      />
    </SchoolModuleShell>
  );
}
