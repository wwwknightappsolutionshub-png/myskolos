import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { ReportCardBoardClient } from './board-client';

export const dynamic = 'force-dynamic';

export default async function ReportCardBoardPage({
  params,
  searchParams,
}: {
  params: Promise<{ classId: string }>;
  searchParams: Promise<{ term?: string }>;
}) {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const allowed = me.roles.includes('school_admin') || me.roles.includes('teacher');
  if (!allowed) {
    return (
      <SchoolModuleShell title="Report cards" purpose="Teacher or administrator access is required.">
        <Alert tone="error">Only school administrators and teachers can open class sheets.</Alert>
      </SchoolModuleShell>
    );
  }
  const { classId } = await params;
  const { term } = await searchParams;
  return (
    <SchoolModuleShell
      title="Class sheets"
      purpose="Issued report cards for this class. Hidden subjects stay scored but leave totals and the printed card until you rebuild."
      actions={[{ href: '/app/report-cards', label: 'Back to classes' }]}
    >
      <ReportCardBoardClient classId={classId} initialTermId={term ?? ''} />
    </SchoolModuleShell>
  );
}
