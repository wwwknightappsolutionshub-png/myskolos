import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { AdmissionsClient, type PipelineSummary } from './admissions-client';
import { EnrolmentBoardView, type EnrolmentBoard } from '../students/enrolment-board';
import '../students/enrol.css';

export const dynamic = 'force-dynamic';

const EMPTY_PIPELINE: PipelineSummary = {
  total: 0,
  byStatus: {
    received: 0,
    under_review: 0,
    waitlisted: 0,
    offered: 0,
    accepted: 0,
    enrolled: 0,
    rejected: 0,
    withdrawn: 0,
  },
  inPipeline: 0,
  awaitingAcceptance: 0,
  readyToEnrol: 0,
};

export default async function AdmissionsPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;

  const [appsRes, yearsRes, pipelineRes, boardRes] = await Promise.all([
    serverApiFetch('/api/v1/admissions/applications?limit=100'),
    serverApiFetch('/api/v1/school/academic-years'),
    serverApiFetch('/api/v1/admissions/pipeline'),
    serverApiFetch('/api/v1/students/board'),
  ]);
  if (!appsRes.ok || !yearsRes.ok) {
    return (
      <Alert tone="error">
        Unable to load admissions ({appsRes.status}/{yearsRes.status}).
      </Alert>
    );
  }
  const applications = (await appsRes.json()) as {
    applications: Array<{
      id: string;
      applicationNumber: string;
      academicYearId: string;
      intendedGradeLevelId: string | null;
      givenName: string;
      familyName: string;
      preferredName: string | null;
      dateOfBirth: string;
      status: string;
      decisionReason: string | null;
      studentId: string | null;
      guardian: {
        givenName: string;
        familyName: string;
        email: string | null;
        phone: string | null;
      } | null;
      guardianRelationship: string | null;
    }>;
    total: number;
  };
  const years = (await yearsRes.json()) as {
    academicYears: Array<{ id: string; name: string }>;
  };
  const pipeline = pipelineRes.ok
    ? ((await pipelineRes.json()) as { pipeline: PipelineSummary }).pipeline
    : EMPTY_PIPELINE;

  return (
    <SchoolModuleShell
      title="Admissions"
      purpose="School-local applications and decisions. Enrolment is a separate command after offer acceptance. Guardian contacts do not grant portal access."
      actions={[
        { href: '/app/students', label: 'Students' },
        { href: '/app/guardians', label: 'Guardians' },
      ]}
      destinations={[
        { href: '/app/students', label: 'Students', detail: 'Enrolment records' },
        { href: '/app/guardians', label: 'Guardians', detail: 'Family links' },
        { href: '/app/academics', label: 'Academics', detail: 'Years & classes' },
        { href: '/app/fees', label: 'Accounts & Ledger', detail: 'After enrolment' },
      ]}
    >
      {boardRes.ok ? (
        <EnrolmentBoardView board={((await boardRes.json()) as { board: EnrolmentBoard }).board} />
      ) : (
        <Alert>Enrolment figures are unavailable ({boardRes.status}).</Alert>
      )}
      {!pipelineRes.ok ? (
        <Alert>
          Pipeline summary unavailable ({pipelineRes.status}). List still loaded from live data.
        </Alert>
      ) : null}
      <AdmissionsClient
        canEdit={me.roles.includes('school_admin')}
        years={years.academicYears}
        initial={applications}
        initialPipeline={pipeline}
      />
    </SchoolModuleShell>
  );
}
