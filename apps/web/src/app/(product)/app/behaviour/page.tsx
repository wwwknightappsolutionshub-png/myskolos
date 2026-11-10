import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { BehaviourClient } from './behaviour-client';

export const dynamic = 'force-dynamic';

export default async function BehaviourPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const admin = me.roles.includes('school_admin');
  const res = await serverApiFetch('/api/v1/behaviour/incidents');
  if (!res.ok) {
    return (
      <SchoolModuleShell title="Behaviour" purpose="Need-to-know incident records.">
        <Alert tone="error">
          {res.status === 403
            ? 'Only school staff who record or review incidents can open this page. Parents and students cannot see incident detail.'
            : `Unable to load behaviour (${res.status}).`}
        </Alert>
      </SchoolModuleShell>
    );
  }
  const data = (await res.json()) as {
    incidents: Array<{
      id: string;
      happenedOn: string;
      title: string;
      body: string;
      status: string;
      createdBy: string;
      assignedName: string | null;
      students: Array<{ studentId: string; name: string }>;
      canDecide: boolean;
    }>;
  };
  return (
    <SchoolModuleShell
      title="Behaviour"
      purpose="Record incidents, staff decisions and follow-up work. Incident detail is not shown to parents or students."
    >
      <BehaviourClient admin={admin} incidents={data.incidents} />
    </SchoolModuleShell>
  );
}
