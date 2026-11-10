import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { LibraryHoldsBoard } from '../library-desk-client';

export const dynamic = 'force-dynamic';

export default async function LibraryHoldsPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  return (
    <SchoolModuleShell
      title="Holds"
      purpose="Queue a title for a pupil. Issue is blocked while another pupil is first in line."
      actions={[{ href: '/app', label: 'Dashboard' }]}
    >
      <LibraryHoldsBoard />
    </SchoolModuleShell>
  );
}
