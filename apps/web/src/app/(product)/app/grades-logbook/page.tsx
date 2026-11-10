import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { GradesLogbookClient } from './grades-logbook-client';

export const dynamic = 'force-dynamic';

export default async function GradesLogbookPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;

  const allowed =
    me.roles.includes('school_admin') || me.roles.includes('teacher');
  if (!allowed) {
    return (
      <SchoolModuleShell title="Grades Logbook" purpose="Teacher or administrator access is required.">
        <Alert tone="error">Only school administrators and teachers can open the grades logbook.</Alert>
      </SchoolModuleShell>
    );
  }

  const [classesRes, termsRes] = await Promise.all([
    // Empty academicYearId = do not auto-select current year (UI starts on "Select one").
    serverApiFetch('/api/v1/grades-logbook/classes?academicYearId='),
    serverApiFetch('/api/v1/school/academic-terms'),
  ]);

  if (!classesRes.ok || !termsRes.ok) {
    return (
      <Alert tone="error">
        Unable to load grades logbook ({[classesRes.status, termsRes.status].join('/')}).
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
      yearName?: string;
      isCurrent?: boolean;
    }>;
  };

  return (
    <SchoolModuleShell
      title="Grades Logbook"
      purpose={
        me.roles.includes('school_admin')
          ? 'Enter scores for any class and subject. Teachers enter scores for their own subjects from their gradebook; you can do it for any of them here.'
          : 'Choose academic year, class and term, then open your subject gradebook to enter marks.'
      }
      actions={[
        { href: '/app/report-cards', label: 'Report cards' },
        { href: '/app/academics', label: 'Academics', primary: true },
      ]}
      destinations={[
        { href: '/app/report-cards', label: 'Report Cards', detail: 'Issue & print' },
        { href: '/app/result-checker', label: 'Result Checker', detail: 'PINs' },
        { href: '/app/exam-page', label: 'Exam Page', detail: 'Papers' },
      ]}
    >
      <GradesLogbookClient
        isAdmin={me.roles.includes('school_admin')}
        initialYears={classesData.years}
        terms={termsData.academicTerms}
      />
    </SchoolModuleShell>
  );
}
