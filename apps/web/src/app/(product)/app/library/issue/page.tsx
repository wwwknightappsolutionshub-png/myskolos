import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { LibraryIssueBoard } from '../library-desk-client';

export const dynamic = 'force-dynamic';

export default async function LibraryIssuePage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  return (
    <SchoolModuleShell
      title="Issue a copy"
      purpose="Loan a physical copy to a pupil. This is not a family request."
      actions={[{ href: '/app', label: 'Dashboard' }]}
    >
      <LibraryIssueBoard />
    </SchoolModuleShell>
  );
}
