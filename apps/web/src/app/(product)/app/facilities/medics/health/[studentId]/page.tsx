import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { HealthDetailClient } from './health-detail-client';

export const dynamic = 'force-dynamic';

export default async function MedicsHealthDetailPage({
  params,
}: {
  params: Promise<{ studentId: string }>;
}) {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const { studentId } = await params;
  return (
    <SchoolModuleShell title="Health" purpose="Structured health profile, vaccinations and sickbay visits for this student.">
      <HealthDetailClient studentId={studentId} />
    </SchoolModuleShell>
  );
}
