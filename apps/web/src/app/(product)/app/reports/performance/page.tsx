import Link from 'next/link';
import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { ReportsPerformanceClient } from '../reports-client';
import '../../results/released-performance.css';
import '../reports-hub.css';

export const dynamic = 'force-dynamic';

type PerfSection = 'recording' | 'academic' | 'attendance' | 'enrolment';

function parseSection(raw: string | undefined): PerfSection {
  if (raw === 'academic' || raw === 'attendance' || raw === 'enrolment' || raw === 'recording') {
    return raw;
  }
  return 'recording';
}

export default async function ReportsPerformancePage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string }>;
}) {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const isAdmin = me.roles.includes('school_admin');
  const isTeacher = me.roles.includes('teacher');
  if (!isAdmin && !isTeacher) {
    return (
      <SchoolModuleShell
        title="Reports & Performance"
        purpose="Recording, academic, attendance, and enrolment summaries."
      >
        <Alert tone="error">
          Reports &amp; Performance require a school administrator or teacher.
        </Alert>
        <p>
          <Link href="/app/reports">Back to all reports</Link>
        </p>
      </SchoolModuleShell>
    );
  }

  const { section } = await searchParams;
  const initialTab = parseSection(section);

  const ctxRes = await serverApiFetch('/api/v1/performance/context');
  if (!ctxRes?.ok) {
    return <Alert tone="error">Unable to load Reports &amp; Performance ({ctxRes?.status}).</Alert>;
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
      purpose="Live summaries for the selected term. Open another report from the catalogue."
    >
      <nav className="ms-hub-back" aria-label="Reports navigation">
        <Link href="/app/reports">← All reports</Link>
      </nav>
      <ReportsPerformanceClient
        key={initialTab}
        admin={isAdmin}
        currentTermId={ctx.currentTermId}
        attendanceLinePercent={ctx.attendanceLinePercent}
        subjectPeriodAttendance={Boolean(ctx.subjectPeriodAttendance)}
        years={ctx.years}
        terms={ctx.terms}
        initialTab={initialTab}
      />
    </SchoolModuleShell>
  );
}