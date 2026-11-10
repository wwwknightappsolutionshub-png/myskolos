import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { ReportsPerformanceClient } from './reports-client';

export const dynamic = 'force-dynamic';

export default async function ReportsPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const isAdmin = me.roles.includes('school_admin');
  const isTeacher = me.roles.includes('teacher');
  if (!isAdmin && !isTeacher) {
    return (
      <SchoolModuleShell
        title="Reports & Performance"
        purpose="School summaries of recording, results, attendance and enrolment."
      >
        <Alert tone="error">
          Reports & Performance requires a school administrator or teacher. Guardians and students
          use the portal for their own linked records.
        </Alert>
      </SchoolModuleShell>
    );
  }

  const ctxRes = await serverApiFetch('/api/v1/performance/context');
  if (!ctxRes.ok) {
    return <Alert tone="error">Unable to load Reports & Performance ({ctxRes.status}).</Alert>;
  }
  const ctx = (await ctxRes.json()) as {
    admin: boolean;
    currentTermId: string;
    attendanceLinePercent: number;
    subjectPeriodAttendance: boolean;
    years: Array<{ id: string; name: string }>;
    terms: Array<{
      id: string;
      academicYearId: string;
      name: string;
      startsOn: string;
      endsOn: string;
    }>;
  };

  return (
    <SchoolModuleShell
      title="Reports & Performance"
      purpose="Are registers, scores and report cards getting in this term — and where aren't they? This page counts records, not results, except on Academic."
    >
      <ReportsPerformanceClient
        admin={isAdmin}
        currentTermId={ctx.currentTermId}
        attendanceLinePercent={ctx.attendanceLinePercent}
        subjectPeriodAttendance={Boolean(ctx.subjectPeriodAttendance)}
        years={ctx.years}
        terms={ctx.terms}
      />
    </SchoolModuleShell>
  );
}
