import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { PupilsIdClient } from './pupils-id-client';

export const dynamic = 'force-dynamic';

type RosterRow = {
  studentId: string;
  admissionNumber: string;
  givenName: string;
  familyName: string;
  preferredName: string | null;
  dateOfBirth: string;
  classGroupId: string;
  className: string;
  academicYearId: string;
  photoDocumentId: string | null;
  cardIssued: boolean;
  cardId: string | null;
  cardNumber: string | null;
  qrToken: string | null;
  issuedAt: string | null;
};

export default async function PupilsIdPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;

  const canEdit = me.roles.includes('school_admin');
  if (!canEdit) {
    return (
      <SchoolModuleShell title="Pupils ID" purpose="Administrator access is required.">
        <Alert tone="error">School administrator access is required for pupil ID cards.</Alert>
      </SchoolModuleShell>
    );
  }

  const [yearsRes, classesRes] = await Promise.all([
    serverApiFetch('/api/v1/school/academic-years'),
    serverApiFetch('/api/v1/school/classes'),
  ]);
  if (!yearsRes.ok || !classesRes.ok) {
    return (
      <Alert tone="error">
        Unable to load Pupils ID filters ({yearsRes.status}/{classesRes.status}).
      </Alert>
    );
  }

  const years = (await yearsRes.json()) as {
    academicYears: Array<{ id: string; name: string; isCurrent?: boolean }>;
  };
  const classes = (await classesRes.json()) as {
    classes: Array<{ id: string; name: string; academicYearId: string }>;
  };

  const currentYear =
    years.academicYears.find((y) => y.isCurrent) ?? years.academicYears[0] ?? null;

  let initial = { rows: [] as RosterRow[], total: 0 };
  let printContext = { schoolName: 'School', schoolPhone: null as string | null };

  if (currentYear) {
    const rosterRes = await serverApiFetch(
      `/api/v1/pupils-id?academicYearId=${encodeURIComponent(currentYear.id)}&limit=100`,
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
      title="Print ID cards"
      purpose="Issue school-local pupil identity cards with photo and QR. Form teachers can scan the QR to clock daily attendance."
      actions={[
        { href: '/app/students', label: 'Students' },
        { href: '/app/attendance', label: 'Attendance', primary: true },
      ]}
      destinations={[
        { href: '/app/students', label: 'Students', detail: 'Directory' },
        { href: '/app/guardians', label: 'Guardians', detail: 'Family links' },
        { href: '/app/admissions', label: 'Admissions', detail: 'Applications' },
      ]}
    >
      <PupilsIdClient
        canEdit={canEdit}
        years={years.academicYears}
        classes={classes.classes}
        initialYearId={currentYear?.id ?? ''}
        initial={initial}
        initialPrintContext={printContext}
      />
    </SchoolModuleShell>
  );
}
