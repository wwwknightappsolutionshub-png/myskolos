import { redirect } from 'next/navigation';
import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { reportCardsFor } from './reports-catalogue';
import { ReportsHub } from './reports-hub';
import './reports-hub.css';

export const dynamic = 'force-dynamic';

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string }>;
}) {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const isAdmin = me.roles.includes('school_admin');
  const isTeacher = me.roles.includes('teacher');
  const cards = reportCardsFor(me.roles);
  const canPerformance = isAdmin || isTeacher;

  const { section } = await searchParams;
  if (
    section === 'academic' ||
    section === 'attendance' ||
    section === 'enrolment' ||
    section === 'recording'
  ) {
    redirect(`/app/reports/performance?section=${section}`);
  }

  if (!canPerformance && cards.length === 0) {
    return (
      <SchoolModuleShell
        title="Reports"
        purpose="School summaries of recording, results, attendance and enrolment."
      >
        <Alert tone="error">
          Reports require a school administrator or teacher. Guardians and students use the portal
          for their own linked records.
        </Alert>
      </SchoolModuleShell>
    );
  }

  return (
    <SchoolModuleShell
      title="Reports"
      purpose="One place to open the reports this school already keeps."
    >
      <ReportsHub cards={cards} />
    </SchoolModuleShell>
  );
}