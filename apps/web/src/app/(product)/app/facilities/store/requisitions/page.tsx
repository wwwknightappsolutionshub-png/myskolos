import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { StoreRequisitionsBoard } from '../store-wave3-client';

export const dynamic = 'force-dynamic';

export default async function StoreRequisitionsPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  return (
    <SchoolModuleShell
      title="Requisitions"
      purpose="Staff or class requests. Packing issues stock; write-off stays with the school administrator."
      actions={[{ href: '/app/facilities/store', label: 'Store' }]}
    >
      <StoreRequisitionsBoard />
    </SchoolModuleShell>
  );
}
