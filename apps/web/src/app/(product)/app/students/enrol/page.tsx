import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { EnrolmentWizard } from './enrolment-wizard';

export const dynamic = 'force-dynamic';

export default async function EnrolStudentPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  if (!me.roles.includes('school_admin')) {
    return <Alert tone="error">Only school administrators can enrol students.</Alert>;
  }
  const [yearsRes, classesRes] = await Promise.all([
    serverApiFetch('/api/v1/school/academic-years'),
    serverApiFetch('/api/v1/school/classes'),
  ]);
  if (!yearsRes.ok || !classesRes.ok) {
    return <Alert tone="error">Could not load academic structure.</Alert>;
  }
  const yearsBody = (await yearsRes.json()) as { academicYears?: Array<{ id: string; name: string }> };
  const classesBody = (await classesRes.json()) as {
    classes?: Array<{ id: string; name: string; academicYearId: string }>;
  };
  const years = yearsBody.academicYears ?? [];
  const classes = classesBody.classes ?? [];
  return (
    <SchoolModuleShell title="Enrol student" purpose="Five-step wizard. All steps save together on the final continue.">
      <EnrolmentWizard years={years} classes={classes} />
    </SchoolModuleShell>
  );
}