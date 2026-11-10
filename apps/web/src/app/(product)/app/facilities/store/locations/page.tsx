import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { StoreLocationsBoard } from '../store-wave3-client';

export const dynamic = 'force-dynamic';

export default async function StoreLocationsPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  return (
    <SchoolModuleShell
      title="Store locations"
      purpose="Named rooms on this school host. Stock still moves with ordinary receive and issue notes."
      actions={[{ href: '/app/facilities/store', label: 'Store' }]}
    >
      <StoreLocationsBoard />
    </SchoolModuleShell>
  );
}
