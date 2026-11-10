import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { HostelsClient, type HostelTab } from './hostels-client';

export async function HostelsDeskPage({
  tab,
  title,
  purpose,
}: {
  tab: HostelTab;
  title: string;
  purpose: string;
}) {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const houseDesk =
    me.roles.includes('house_master') &&
    !me.roles.includes('school_admin') &&
    !me.roles.includes('teacher');
  return (
    <SchoolModuleShell
      title={title}
      purpose={purpose}
      pageClass="ms-ov--house"
      actions={[{ href: houseDesk ? '/app' : '/app/facilities/hostels', label: 'Dashboard' }]}
    >
      <HostelsClient roles={me.roles} initialTab={tab} />
    </SchoolModuleShell>
  );
}
