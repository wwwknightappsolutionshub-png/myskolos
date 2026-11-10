import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { ReportCardStudentClient } from './student-client';

export const dynamic = 'force-dynamic';

export default async function ReportCardStudentPage({
  params,
  searchParams,
}: {
  params: Promise<{ classId: string; studentId: string }>;
  searchParams: Promise<{ term?: string }>;
}) {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const allowed = me.roles.includes('school_admin') || me.roles.includes('teacher');
  if (!allowed) {
    return (
      <SchoolModuleShell title="Report card" purpose="Teacher or administrator access is required.">
        <Alert tone="error">Only school administrators and teachers can view this card.</Alert>
      </SchoolModuleShell>
    );
  }
  const { classId, studentId } = await params;
  const { term } = await searchParams;
  return (
    <SchoolModuleShell
      title="Student report card"
      purpose="Issued scores and the form teacher comment for this pupil."
      actions={[
        {
          href: `/app/report-cards/${classId}${term ? `?term=${encodeURIComponent(term)}` : ''}`,
          label: 'Back to board',
        },
      ]}
    >
      <ReportCardStudentClient classId={classId} studentId={studentId} termId={term ?? ''} />
    </SchoolModuleShell>
  );
}
