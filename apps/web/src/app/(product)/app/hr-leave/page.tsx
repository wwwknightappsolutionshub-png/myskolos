import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { HrLeaveClient } from './hr-leave-client';

export const dynamic = 'force-dynamic';

export default async function HrLeavePage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const admin = me.roles.includes('school_admin');

  const [typesRes, reqRes, balRes] = await Promise.all([
    serverApiFetch('/api/v1/hr/leave/types'),
    serverApiFetch('/api/v1/hr/leave/requests'),
    serverApiFetch('/api/v1/hr/leave/balances'),
  ]);
  if (!typesRes.ok || !reqRes.ok || !balRes.ok) {
    const status = [typesRes.status, reqRes.status, balRes.status].join('/');
    if (typesRes.status === 403 && reqRes.status === 403) {
      return (
        <SchoolModuleShell title="Leave" purpose="Staff leave applications.">
          <Alert tone="error">A staff directory profile or school administrator access is required.</Alert>
        </SchoolModuleShell>
      );
    }
    return <Alert tone="error">Unable to load leave ({status}).</Alert>;
  }

  const types = (await typesRes.json()) as {
    types: Array<{
      id: string;
      code: string;
      name: string;
      entitlementDaysPerYear: number;
      active: boolean;
    }>;
  };
  const requests = (await reqRes.json()) as {
    requests: Array<{
      id: string;
      staffName: string;
      leaveTypeName: string;
      startsOn: string;
      endsOn: string;
      days: number;
      reason: string;
      status: string;
      canDecide: boolean;
    }>;
  };
  const balances = (await balRes.json()) as {
    balances: Array<{
      staffName: string;
      leaveTypeName: string;
      year: number;
      entitlementDays: number;
      approvedDays: number;
      remainingDays: number;
    }>;
  };

  return (
    <SchoolModuleShell
      title="Leave"
      purpose="Apply for leave against school-configured types. School administrators approve or reject. Remaining days are entitlement minus approved days in the calendar year. Does not change payroll or the class register."
      actions={[{ href: '/app/staff', label: 'Staff' }]}
    >
      <HrLeaveClient
        admin={admin}
        types={types.types}
        requests={requests.requests}
        balances={balances.balances}
      />
    </SchoolModuleShell>
  );
}
