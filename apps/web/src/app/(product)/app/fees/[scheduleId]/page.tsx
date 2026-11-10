import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { ScheduleInvoicesClient } from './schedule-invoices-client';

export const dynamic = 'force-dynamic';

export default async function FeeSchedulePage({
  params,
}: {
  params: Promise<{ scheduleId: string }>;
}) {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  if (!me.roles.includes('school_admin')) {
    return <Alert tone="error">School administrator access is required.</Alert>;
  }
  const { scheduleId } = await params;
  const [schedRes, invRes] = await Promise.all([
    serverApiFetch(`/api/v1/fees/schedules/${scheduleId}`),
    serverApiFetch(`/api/v1/fees/invoices?feeScheduleId=${scheduleId}`),
  ]);
  if (!schedRes.ok) {
    return <Alert tone="error">Fee schedule was not found.</Alert>;
  }
  if (!invRes.ok) {
    return <Alert tone="error">Unable to load invoices.</Alert>;
  }
  const schedule = (await schedRes.json()) as { schedule: Record<string, unknown> };
  const invoices = (await invRes.json()) as { invoices: Array<Record<string, unknown>> };
  const name = String((schedule.schedule as { name?: string }).name ?? 'Fee schedule');
  return (
    <SchoolModuleShell
      title={name}
      purpose="Issued invoices for this fee schedule."
      actions={[{ href: '/app/fees', label: 'Accounts Hub' }]}
    >
      <ScheduleInvoicesClient
        schedule={schedule.schedule as never}
        invoices={invoices.invoices as never}
      />
    </SchoolModuleShell>
  );
}
