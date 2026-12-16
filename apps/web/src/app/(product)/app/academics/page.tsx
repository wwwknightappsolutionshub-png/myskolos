import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { AcademicsClient } from './academics-client';
import { ClassDesk } from './class-desk';
import type { EnrolmentBoard } from '../students/enrolment-board';
import '../students/enrol.css';

export const dynamic = 'force-dynamic';

export default async function AcademicsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const { tab } = await searchParams;
  const initialTab =
    tab === 'calendar' ||
    tab === 'structure' ||
    tab === 'subjects' ||
    tab === 'grading' ||
    tab === 'boundaries'
      ? tab
      : 'calendar';

  const [
    yearsRes,
    gradesRes,
    classesRes,
    campusesRes,
    armsRes,
    termsRes,
    subjectsRes,
    offeringsRes,
    gradingRes,
    boundariesRes,
    boardRes,
  ] = await Promise.all([
    serverApiFetch('/api/v1/school/academic-years'),
    serverApiFetch('/api/v1/school/grade-levels'),
    serverApiFetch('/api/v1/school/classes'),
    serverApiFetch('/api/v1/school/campuses'),
    serverApiFetch('/api/v1/school/class-arms'),
    serverApiFetch('/api/v1/school/academic-terms'),
    serverApiFetch('/api/v1/school/subjects'),
    serverApiFetch('/api/v1/school/class-subject-offerings'),
    serverApiFetch('/api/v1/school/grading-scheme'),
    serverApiFetch('/api/v1/school/grading-boundaries'),
    serverApiFetch('/api/v1/students/board'),
  ]);

  if (
    !yearsRes.ok ||
    !gradesRes.ok ||
    !classesRes.ok ||
    !campusesRes.ok ||
    !armsRes.ok ||
    !termsRes.ok ||
    !subjectsRes.ok ||
    !offeringsRes.ok ||
    !gradingRes.ok ||
    !boundariesRes.ok
  ) {
    return (
      <Alert tone="error">
        Unable to load academic configuration ({yearsRes.status}/{gradesRes.status}/
        {classesRes.status}/{campusesRes.status}/{armsRes.status}/{termsRes.status}/
        {subjectsRes.status}/{offeringsRes.status}/{gradingRes.status}/
        {boundariesRes.status}).
      </Alert>
    );
  }

  const years = (await yearsRes.json()) as {
    academicYears: Array<{
      id: string;
      name: string;
      startsOn: string;
      endsOn: string;
      status: string;
      isCurrent: boolean;
    }>;
  };
  const grades = (await gradesRes.json()) as {
    gradeLevels: Array<{
      id: string;
      code: string;
      displayName: string;
      educationStage: string;
      sequenceNo: number;
      active: boolean;
    }>;
  };
  const classes = (await classesRes.json()) as {
    classes: Array<{
      id: string;
      academicYearId: string;
      gradeLevelId: string;
      campusId: string;
      name: string;
      capacity: number | null;
    }>;
  };
  const campuses = (await campusesRes.json()) as {
    campuses: Array<{
      id: string;
      code: string;
      name: string;
      status: string;
      isDefault: boolean;
    }>;
  };
  const arms = (await armsRes.json()) as {
    arms: Array<{
      id: string;
      classGroupId: string;
      code: string;
      name: string;
      status: string;
    }>;
  };
  const terms = (await termsRes.json()) as {
    academicTerms: Array<{
      id: string;
      academicYearId: string;
      name: string;
      startsOn: string;
      endsOn: string;
      sequenceNo: number;
      status: string;
      isCurrent: boolean;
    }>;
  };
  const subjects = (await subjectsRes.json()) as {
    subjects: Array<{
      id: string;
      code: string;
      name: string;
      subjectGroup: string | null;
      active: boolean;
    }>;
  };
  const offerings = (await offeringsRes.json()) as {
    offerings: Array<{
      id: string;
      classGroupId: string;
      subjectId: string;
      academicYearId: string;
    }>;
  };
  const grading = (await gradingRes.json()) as {
    gradingScheme: {
      id: string;
      name: string;
      status: string;
      isCurrent: boolean;
      components: Array<{
        id: string;
        key: string;
        label: string;
        weight: number;
        sequenceNo: number;
      }>;
      weightsTotal: number;
    };
  };
  const boundaries = (await boundariesRes.json()) as {
    gradeBoundaries: {
      id: string;
      name: string;
      status: string;
      isCurrent: boolean;
      coversZeroToHundred: boolean;
      bands: Array<{
        id: string;
        gradeLabel: string;
        minScore: number;
        maxScore: number;
        remark: string;
        sequenceNo: number;
      }>;
    };
  };

  return (
    <SchoolModuleShell
      title="Academics"
      purpose="Years, terms, classes and subjects for this school. Changes save only after the server confirms."
    >
      <ClassDesk
        canEdit={me.roles.includes('school_admin')}
        board={
          boardRes.ok ? ((await boardRes.json()) as { board: EnrolmentBoard }).board : null
        }
      />
      <AcademicsClient
        canEdit={me.roles.includes('school_admin')}
        initialTab={initialTab}
        initialYears={years.academicYears}
        initialGrades={grades.gradeLevels}
        initialClasses={classes.classes}
        initialCampuses={campuses.campuses}
        initialArms={arms.arms}
        initialTerms={terms.academicTerms}
        initialSubjects={subjects.subjects}
        initialOfferings={offerings.offerings}
        initialGradingScheme={grading.gradingScheme}
        initialGradeBoundaries={boundaries.gradeBoundaries}
      />
    </SchoolModuleShell>
  );
}
