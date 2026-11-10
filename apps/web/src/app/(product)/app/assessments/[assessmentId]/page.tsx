import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { ScoreEntryClient } from './score-entry-client';

export const dynamic = 'force-dynamic';

export default async function AssessmentDetailPage({
  params,
}: {
  params: Promise<{ assessmentId: string }>;
}) {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const { assessmentId } = await params;
  const res = await serverApiFetch(`/api/v1/assessments/${assessmentId}/scores`);
  if (res.status === 403) {
    return (
      <SchoolModuleShell
        kicker="Learning"
        title="Assessment"
        purpose="Score entry for an assigned class–subject assessment."
        actions={[{ href: '/app/assessments', label: 'Back to assessments' }]}
      >
        <Alert tone="error">
          You do not have an active teaching assignment for this assessment.
        </Alert>
      </SchoolModuleShell>
    );
  }
  if (!res.ok) {
    return <Alert tone="error">Unable to load assessment ({res.status}).</Alert>;
  }
  const data = (await res.json()) as {
    assessment: {
      id: string;
      title: string;
      className: string;
      subjectCode: string;
      subjectName: string;
      academicTermName: string;
      maxScore: number;
      status: string;
      assessmentType: string;
    };
    pupils: Array<{
      studentId: string;
      admissionNumber: string;
      givenName: string;
      familyName: string;
      score: number | null;
    }>;
    entered: number;
    missing: number;
  };

  return (
    <SchoolModuleShell
      kicker="Learning · Score book"
      title={data.assessment.title}
      purpose={`${data.assessment.className} / ${data.assessment.subjectCode} ${data.assessment.subjectName} · ${data.assessment.academicTermName} · ${data.assessment.assessmentType} · max ${data.assessment.maxScore}`}
      actions={[
        { href: '/app/assessments', label: 'All assessments' },
        { href: '/app/results', label: 'Results', primary: true },
      ]}
    >
      <ScoreEntryClient
        assessmentId={data.assessment.id}
        maxScore={data.assessment.maxScore}
        status={data.assessment.status}
        canEdit={data.assessment.status === 'open' || me.roles.includes('school_admin')}
        pupils={data.pupils}
        entered={data.entered}
        missing={data.missing}
      />
    </SchoolModuleShell>
  );
}
