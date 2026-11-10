import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { StaffIdClient } from './staff-id-client';

export const dynamic = 'force-dynamic';

type RosterRow = {
  staffId: string;
  staffNumber: string;
  givenName: string;
  familyName: string;
  roleLabel: string;
  jobTitle: string | null;
  photoDocumentId: string | null;
  academicYearId: string;
  cardIssued: boolean;
  cardId: string | null;
  cardNumber: string | null;
  qrToken: string | null;
  issuedAt: string | null;
};

export default async function StaffIdPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;

  const canEdit = me.roles.includes('school_admin');
  if (!canEdit) {
    return (
      <SchoolModuleShell title="Staff ID" purpose="Administrator access is required.">
        <Alert tone="error">School administrator access is required for staff ID cards.</Alert>
      </SchoolModuleShell>
    );
  }

  const yearsRes = await serverApiFetch('/api/v1/school/academic-years');
  if (!yearsRes.ok) {
    return <Alert tone="error">Unable to load Staff ID session list ({yearsRes.status}).</Alert>;
  }

  const years = (await yearsRes.json()) as {
    academicYears: Array<{ id: string; name: string; isCurrent?: boolean }>;
  };
  const currentYear =
    years.academicYears.find((y) => y.isCurrent) ?? years.academicYears[0] ?? null;

  let initial = { rows: [] as RosterRow[], total: 0 };
  let printContext = { schoolName: 'School', schoolPhone: null as string | null };

  if (currentYear) {
    const rosterRes = await serverApiFetch(
      `/api/v1/staff-id?academicYearId=${encodeURIComponent(currentYear.id)}&limit=100`,
    );
    if (rosterRes.ok) {
      const data = (await rosterRes.json()) as {
        rows: RosterRow[];
        total: number;
        printContext?: { schoolName: string; schoolPhone: string | null };
      };
      initial = { rows: data.rows, total: data.total };
      if (data.printContext) printContext = data.printContext;
    }
  }

  return (
    <SchoolModuleShell
      title="Staff ID cards"
      purpose="Issue school-local staff identity cards for the academic session. Scan the QR to clock in and out."
      actions={[
        { href: '/app/staff', label: 'Staff' },
        { href: '/app/pupils-id', label: 'Pupils ID', primary: true },
      ]}
      destinations={[
        { href: '/app/staff', label: 'Staff', detail: 'Directory and bio' },
        { href: '/app/pupils-id', label: 'Pupils ID', detail: 'Student cards' },
        { href: '/app/payroll', label: 'Payroll', detail: 'Pay runs' },
      ]}
    >
      <StaffIdClient
        canEdit={canEdit}
        years={years.academicYears}
        initialYearId={currentYear?.id ?? ''}
        initial={initial}
        initialPrintContext={printContext}
      />
    </SchoolModuleShell>
  );
}
