import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { AssessmentsClient } from './assessments-client';

export const dynamic = 'force-dynamic';

export default async function AssessmentsPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const canUse = me.roles.includes('school_admin') || me.roles.includes('teacher');
  if (!canUse) {
    return (
      <SchoolModuleShell
        kicker="Learning"
        title="Assessments"
        purpose="Create assessments and enter pupil scores for your teaching assignments."
      >
        <Alert tone="error">
          Assessments require a school administrator or an active subject teaching assignment.
        </Alert>
      </SchoolModuleShell>
    );
  }

  const [offerRes, listRes, termRes] = await Promise.all([
    serverApiFetch('/api/v1/assessments/offerings'),
    serverApiFetch('/api/v1/assessments'),
    serverApiFetch('/api/v1/school/academic-terms'),
  ]);
  if (!offerRes.ok || !listRes.ok || !termRes.ok) {
    return (
      <Alert tone="error">
        Unable to load assessments ({offerRes.status}/{listRes.status}/{termRes.status}).
      </Alert>
    );
  }
  const offerings = (await offerRes.json()) as {
    offerings: Array<{
      id: string;
      className: string;
      subjectCode: string;
      subjectName: string;
      academicYearId: string;
      academicYearName: string;
    }>;
  };
  const assessments = (await listRes.json()) as {
    assessments: Array<{
      id: string;
      title: string;
      assessmentType: string;
      status: string;
      maxScore: number;
      className: string;
      subjectCode: string;
      academicTermId: string;
      academicTermName: string;
      classSubjectOfferingId: string;
    }>;
  };
  const terms = (await termRes.json()) as {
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
      kicker="Learning"
      title="Assessments"
      purpose="Pick a class and subject, set up the term’s assessments, then enter scores. Blank marks stay blank — not zero."
      actions={[
        { href: '/app/results', label: 'Results', primary: true },
        { href: '/app/assignments', label: 'Assignments' },
      ]}
    >
      {offerings.offerings.length === 0 && !me.roles.includes('school_admin') ? (
        <Alert tone="error">
          You can only manage assessments for class-subject offerings with an active teaching
          assignment.
        </Alert>
      ) : (
        <AssessmentsClient
          offerings={offerings.offerings}
          assessments={assessments.assessments}
          terms={terms.academicTerms}
        />
      )}
    </SchoolModuleShell>
  );
}
