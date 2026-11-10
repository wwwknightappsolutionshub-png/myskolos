import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { LibraryLoansBoard } from '../library-desk-client';

export const dynamic = 'force-dynamic';

export default async function LibraryLoansPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  return (
    <SchoolModuleShell
      title="Open loans"
      purpose="Copies currently out. Mark returned when the book comes back."
      actions={[{ href: '/app', label: 'Dashboard' }]}
    >
      <LibraryLoansBoard />
    </SchoolModuleShell>
  );
}
