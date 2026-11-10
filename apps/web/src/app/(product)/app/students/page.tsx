import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { StudentsClient } from './students-client';

export const dynamic = 'force-dynamic';

export default async function StudentsPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;

  const [stuRes, yearsRes, classesRes] = await Promise.all([
    serverApiFetch('/api/v1/students?limit=100&sort=name'),
    serverApiFetch('/api/v1/school/academic-years'),
    serverApiFetch('/api/v1/school/classes'),
  ]);
  if (!stuRes.ok || !yearsRes.ok || !classesRes.ok) {
    return (
      <Alert tone="error">
        Unable to load students ({stuRes.status}/{yearsRes.status}/{classesRes.status}).
      </Alert>
    );
  }
  const students = (await stuRes.json()) as {
    students: Array<{
      id: string;
      admissionNumber: string;
      givenName: string;
      familyName: string;
      preferredName: string | null;
      status: string;
      dateOfBirth: string;
      gender: string | null;
      contactEmail: string | null;
      addressLine: string | null;
      customFields: Record<string, string>;
      photoDocumentId: string | null;
      classGroupId: string | null;
      className: string | null;
      enrolledOn: string | null;
    }>;
    total: number;
  };
  const years = (await yearsRes.json()) as { academicYears: Array<{ id: string; name: string }> };
  const classes = (await classesRes.json()) as {
    classes: Array<{ id: string; name: string; academicYearId: string }>;
  };

  return (
    <SchoolModuleShell
      title="Students"
      purpose="School-local student directory: enrolments, guardians and private profile fields. Records are not hard-deleted when inactivated."
      actions={[
        { href: '/app/guardians', label: 'Guardians' },
        { href: '/app/admissions', label: 'Admissions', primary: true },
      ]}
      destinations={[
        { href: '/app/guardians', label: 'Guardians', detail: 'Family links' },
        { href: '/app/admissions', label: 'Admissions', detail: 'Applications' },
        { href: '/app/attendance', label: 'Attendance', detail: 'Registers' },
        { href: '/app/fees', label: 'Accounts & Ledger', detail: 'Invoices' },
      ]}
    >
      <StudentsClient
        canEdit={me.roles.includes('school_admin')}
        years={years.academicYears}
        classes={classes.classes}
        initial={students}
      />
    </SchoolModuleShell>
  );
}
