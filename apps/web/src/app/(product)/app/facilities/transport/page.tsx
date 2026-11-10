import { Suspense } from 'react';
import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { TransportClient } from './transport-client';
import { storekeeperOffFacility } from '@/lib/staff-desk';

export const dynamic = 'force-dynamic';

export default async function TransportPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const houseMasterOnly =
    me.roles.includes('house_master') &&
    !me.roles.includes('school_admin') &&
    !me.roles.includes('driver') &&
    !me.roles.includes('bus_coordinator');
  if (houseMasterOnly) {
    return <Alert tone="error">Transport is not available for the house master role.</Alert>;
  }
  if (storekeeperOffFacility(me.roles)) {
    return <Alert tone="error">Transport is not available for the storekeeper role.</Alert>;
  }
  return (
    <SchoolModuleShell
      title="Transport"
      purpose="Home to school and back. Vehicles, drivers, routes, scans, incidents and SOS."
      pageClass="ms-ov--transport ms-ov--house"
    >
      <Suspense fallback={<p className="ms-child-note">Loading transport…</p>}>
        <TransportClient roles={me.roles} />
      </Suspense>
    </SchoolModuleShell>
  );
}
