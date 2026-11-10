import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { PayrollRunClient } from './payroll-run-client';

export const dynamic = 'force-dynamic';

export default async function PayrollRunPage({
  params,
}: {
  params: Promise<{ payrollRunId: string }>;
}) {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const canOperate =
    me.roles.includes('school_admin') ||
    me.roles.includes('bursar') ||
    me.roles.includes('accounts');
  if (!canOperate) {
    return (
      <SchoolModuleShell title="Payroll" purpose="Run detail is limited to finance staff.">
        <Alert tone="error">School administrator, bursar, or accounts access is required.</Alert>
      </SchoolModuleShell>
    );
  }
  const { payrollRunId } = await params;
  const res = await serverApiFetch(`/api/v1/payroll/runs/${payrollRunId}`);
  if (!res.ok) {
    return (
      <SchoolModuleShell title="Payroll" purpose="This payroll run was not found in this school.">
        <Alert tone="error">Payroll run was not found in this school.</Alert>
      </SchoolModuleShell>
    );
  }
  const payload = (await res.json()) as {
    run: Record<string, unknown>;
    auditEvents: Array<Record<string, unknown>>;
    entries: Array<Record<string, unknown>>;
  };
  return (
    <SchoolModuleShell
      title={`Payroll ${String(payload.run.runNumber)}`}
      purpose="Staff entries are approved on the payroll register. Record the bank reference here after the run is approved — that posts the journal to Accounts Hub."
      actions={[{ href: '/app/payroll', label: 'Back to payroll' }]}
    >
      <PayrollRunClient
        run={payload.run as never}
        auditEvents={payload.auditEvents as never}
        entries={payload.entries as never}
        isAdmin={me.roles.includes('school_admin')}
      />
    </SchoolModuleShell>
  );
}
