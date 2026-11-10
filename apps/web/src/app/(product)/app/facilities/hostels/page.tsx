import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { HostelsClient } from './hostels-client';

export const dynamic = 'force-dynamic';

export default async function HostelsPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  return (
    <SchoolModuleShell
      title="Hostels"
      purpose="Boarding houses, house masters, rooms, boarders, visitors and leave-out."
      pageClass="ms-ov--house"
    >
      <HostelsClient roles={me.roles} />
    </SchoolModuleShell>
  );
}
