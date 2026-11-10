import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { RoleDeskCards } from '@/components/dash/RoleDeskCards';
import { LIBRARY_DESK_CARDS } from '@/lib/role-desk';

export const dynamic = 'force-dynamic';

export default async function LibraryHubPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const canDecide = me.roles.includes('school_admin') || me.roles.includes('librarian');
  if (!canDecide) {
    return (
      <SchoolModuleShell title="Library">
        <Alert tone="error">Library is limited to the librarian and school administrator.</Alert>
      </SchoolModuleShell>
    );
  }
  return (
    <SchoolModuleShell title="Library" purpose="Open a library desk tool. Each card is a separate page.">
      <RoleDeskCards cards={LIBRARY_DESK_CARDS} label="Library tools" />
    </SchoolModuleShell>
  );
}
