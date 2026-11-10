import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { PayrollClient } from './payroll-client';

export const dynamic = 'force-dynamic';

const OPERATOR_ROLES = ['school_admin', 'bursar', 'accounts'];
const VIEW_ROLES = [
  ...OPERATOR_ROLES,
  'teacher',
  'health_officer',
  'librarian',
  'house_master',
  'storekeeper',
  'driver',
  'bus_coordinator',
];

export default async function PayrollPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const canOperate = me.roles.some((role) => OPERATOR_ROLES.includes(role));
  const canView = me.roles.some((role) => VIEW_ROLES.includes(role));
  if (!canView) {
    return (
      <SchoolModuleShell title="Payroll" purpose="Staff payroll is limited to finance and the named staff member.">
        <Alert tone="error">You do not have access to payroll.</Alert>
      </SchoolModuleShell>
    );
  }

  const [entryRes, disputeRes, advanceRes] = await Promise.all([
    serverApiFetch('/api/v1/payroll/entries'),
    serverApiFetch('/api/v1/payroll/disputes'),
    serverApiFetch('/api/v1/payroll/advances'),
  ]);
  if (!entryRes.ok) {
    return <Alert tone="error">Unable to load payroll.</Alert>;
  }
  const entryPayload = (await entryRes.json()) as { entries: Array<Record<string, unknown>> };
  const disputePayload = disputeRes.ok
    ? ((await disputeRes.json()) as { disputes: Array<Record<string, unknown>> })
    : { disputes: [] };
  const advancePayload = advanceRes.ok
    ? ((await advanceRes.json()) as { advances: Array<Record<string, unknown>> })
    : { advances: [] };

  let periods: Array<Record<string, unknown>> = [];
  let runList: Array<{ status?: string }> = [];
  if (canOperate) {
    const [periodRes, runRes] = await Promise.all([
      serverApiFetch('/api/v1/payroll/periods'),
      serverApiFetch('/api/v1/payroll/runs'),
    ]);
    if (!periodRes.ok || !runRes.ok) {
      return <Alert tone="error">Unable to load payroll.</Alert>;
    }
    periods = ((await periodRes.json()) as { periods: Array<Record<string, unknown>> }).periods;
    runList = ((await runRes.json()) as { runs: Array<{ status?: string }> }).runs ?? [];
  }

  return (
    <SchoolModuleShell
      title={canOperate ? 'Payroll' : 'Payslip'}
      purpose={
        canOperate
          ? 'Create a staff payroll for a calendar period. Bursar and accounts submit for owner/admin approval. Owner/admin create is approved immediately. Transfer to Accounts Hub still uses an offline bank reference.'
          : 'Payslips sent to you by bursar or school owner. Download the PDF or preview the posted amounts. This is not a bank-transfer confirmation.'
      }
    >
      <PayrollClient
        accountId={me.accountId}
        canOperate={canOperate}
        isAdmin={me.roles.includes('school_admin')}
        periods={periods as never}
        runs={runList as never}
        entries={entryPayload.entries as never}
        disputes={disputePayload.disputes as never}
        advances={advancePayload.advances as never}
      />
    </SchoolModuleShell>
  );
}
