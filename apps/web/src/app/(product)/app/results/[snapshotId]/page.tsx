import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { SnapshotClient } from './snapshot-client';

export const dynamic = 'force-dynamic';

export default async function ResultSnapshotPage({
  params,
}: {
  params: Promise<{ snapshotId: string }>;
}) {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const { snapshotId } = await params;
  const [one, hist] = await Promise.all([
    serverApiFetch(`/api/v1/results/${snapshotId}`),
    serverApiFetch(`/api/v1/results/${snapshotId}/history`),
  ]);
  if (one.status === 403 || hist.status === 403) {
    return (
      <SchoolModuleShell title="Result snapshot" purpose="Teaching assignment is required for this record.">
        <Alert tone="error">
          You do not have an active teaching assignment for this result snapshot.
        </Alert>
      </SchoolModuleShell>
    );
  }
  if (!one.ok) {
    return <Alert tone="error">Unable to load snapshot ({one.status}).</Alert>;
  }
  const data = (await one.json()) as {
    snapshot: {
      id: string;
      versionNo: number;
      status: string;
      completeness: string;
      missingCount: number;
      enteredCount: number;
      assessmentCount: number;
      termTotal: number | null;
      gradeLabel: string | null;
      generatedAt: string;
      payload: {
        policyId: string;
        policyApproval: string;
        aggregatesAvailable: boolean;
        termTotal: number | null;
        gradeLabel: string | null;
        student: { admissionNumber: string; givenName: string; familyName: string };
        enrolment: { className: string };
        offering: { subjectCode: string; subjectName: string };
        academicYear: { name: string };
        academicTerm: { name: string; startsOn: string; endsOn: string };
        assessments: Array<{
          assessmentId: string;
          title: string;
          assessmentType: string;
          maxScore: number;
          score: number | null;
          missing: boolean;
        }>;
      };
    };
  };
  const history = hist.ok
    ? ((await hist.json()) as { snapshots: (typeof data.snapshot)[] }).snapshots
    : [data.snapshot];

  return (
    <SchoolModuleShell
      title={`${data.snapshot.payload.student.givenName} ${data.snapshot.payload.student.familyName}`}
      purpose={`${data.snapshot.payload.offering.subjectName} · ${data.snapshot.payload.academicTerm.name}`}
      actions={[{ href: '/app/results', label: 'Results' }]}
    >
      <SnapshotClient
        initial={data.snapshot}
        history={history}
        canApprove={me.roles.includes('school_admin')}
      />
    </SchoolModuleShell>
  );
}
