import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { ReportCardsClient } from './report-cards-client';

export const dynamic = 'force-dynamic';

export default async function ReportCardsPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;

  const allowed =
    me.roles.includes('school_admin') || me.roles.includes('teacher');
  if (!allowed) {
    return (
      <SchoolModuleShell title="Report Cards" purpose="Teacher or administrator access is required.">
        <Alert tone="error">Only school administrators and teachers can manage report cards.</Alert>
      </SchoolModuleShell>
    );
  }

  const [classesRes, termsRes] = await Promise.all([
    serverApiFetch('/api/v1/grades-logbook/classes?academicYearId='),
    serverApiFetch('/api/v1/school/academic-terms'),
  ]);
  if (!classesRes.ok || !termsRes.ok) {
    return (
      <Alert tone="error">
        Unable to load report cards ({[classesRes.status, termsRes.status].join('/')}).
      </Alert>
    );
  }

  const classesData = (await classesRes.json()) as {
    classes: Array<{
      id: string;
      name: string;
      academicYearId: string;
      educationStage: string;
      yearName: string;
      band: 'lower' | 'higher';
    }>;
    years: Array<{
      id: string;
      name: string;
      isCurrent: boolean;
      status: string;
      classCount: number;
    }>;
    selectedAcademicYearId: string | null;
  };
  const termsData = (await termsRes.json()) as {
    academicTerms: Array<{
      id: string;
      name: string;
      academicYearId: string;
      startsOn: string;
      endsOn: string;
    }>;
  };

  return (
    <SchoolModuleShell
      title="Report Cards"
      purpose="Pick a term and class to review issued report cards. Parents redeem Result PINs on the Result Checker."
      actions={[
        { href: '/app/grades-logbook', label: 'Grades logbook' },
        { href: '/app/result-checker', label: 'Result PINs' },
      ]}
      destinations={[
        { href: '/app/grades-logbook', label: 'Grades Logbook', detail: 'Marks' },
        { href: '/app/result-checker', label: 'Result Checker', detail: 'PINs' },
      ]}
    >
      <ReportCardsClient
        isAdmin={me.roles.includes('school_admin')}
        initialClasses={classesData.classes}
        initialYears={classesData.years}
        initialAcademicYearId={classesData.selectedAcademicYearId ?? ''}
        terms={termsData.academicTerms}
      />
    </SchoolModuleShell>
  );
}
