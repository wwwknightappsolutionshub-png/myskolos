import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { LibraryLoansBoard } from '../library-desk-client';

export const dynamic = 'force-dynamic';

export default async function LibraryOverduePage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  return (
    <SchoolModuleShell
      title="Overdue"
      purpose="Open loans past the due date. Fines stay staff-adjusted."
      actions={[{ href: '/app', label: 'Dashboard' }]}
    >
      <LibraryLoansBoard overdueOnly />
    </SchoolModuleShell>
  );
}
