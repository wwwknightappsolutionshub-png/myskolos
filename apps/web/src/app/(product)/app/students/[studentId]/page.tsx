import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { StudentDetailClient, type StudentDetailBundle } from './student-detail-client';

export const dynamic = 'force-dynamic';

export default async function StudentDetailPage({
  params,
}: {
  params: Promise<{ studentId: string }>;
}) {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const { studentId } = await params;
  const res = await serverApiFetch(`/api/v1/students/${studentId}`);
  if (!res.ok) {
    return (
      <SchoolModuleShell title="Student" purpose="This record is not available in this school.">
        <Alert tone="error">Student was not found or is not available in this school.</Alert>
      </SchoolModuleShell>
    );
  }
  const bundle = (await res.json()) as StudentDetailBundle;
  const name = `${bundle.student.givenName} ${bundle.student.familyName}`.trim() || 'Student';

  return (
    <SchoolModuleShell
      title={name}
      purpose={
        bundle.student.admissionNumber
          ? `Admission ${bundle.student.admissionNumber}`
          : 'School student record'
      }
      actions={[{ href: '/app/students', label: 'Students' }]}
    >
      <StudentDetailClient bundle={bundle} roles={me.roles} />
    </SchoolModuleShell>
  );
}
