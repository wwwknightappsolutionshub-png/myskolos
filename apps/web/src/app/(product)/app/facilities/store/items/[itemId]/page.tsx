import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { StoreItemClient } from '../../store-item-client';

export const dynamic = 'force-dynamic';

export default async function StoreItemPage({ params }: { params: Promise<{ itemId: string }> }) {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const { itemId } = await params;
  return (
    <SchoolModuleShell title="Store" purpose="Item stock, restock, issue, sales and write-off.">
      <StoreItemClient itemId={itemId} />
    </SchoolModuleShell>
  );
}
