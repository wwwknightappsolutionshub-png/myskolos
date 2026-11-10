import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { BoardersClient } from './boarders-client';

export const dynamic = 'force-dynamic';

export default async function BoardersPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  return (
    <SchoolModuleShell
      title="Boarders"
      purpose="The boarders in your hostel this term, and who has come to visit them."
      pageClass="ms-ov--house"
    >
      <BoardersClient />
    </SchoolModuleShell>
  );
}
