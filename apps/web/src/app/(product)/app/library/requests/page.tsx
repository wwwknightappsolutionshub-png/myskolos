import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { LibraryRequestsBoard } from '../library-requests-client';

export const dynamic = 'force-dynamic';

export default async function LibraryRequestsPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const canDecide = me.roles.includes('school_admin') || me.roles.includes('librarian');
  if (!canDecide) {
    return (
      <SchoolModuleShell title="Family requests">
        <Alert tone="error">Library requests are limited to the librarian and school administrator.</Alert>
      </SchoolModuleShell>
    );
  }
  return (
    <SchoolModuleShell
      title="Family requests"
      purpose="Guardian loan requests. Accept, decline or close. This does not issue a copy by itself."
      actions={[{ href: '/app', label: 'Dashboard' }]}
    >
      <LibraryRequestsBoard />
    </SchoolModuleShell>
  );
}
