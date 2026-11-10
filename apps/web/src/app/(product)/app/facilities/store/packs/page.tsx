import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { StorePacksBoard } from '../store-wave3-client';

export const dynamic = 'force-dynamic';

export default async function StorePacksPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  return (
    <SchoolModuleShell
      title="Uniform packs"
      purpose="Name a set of items and issue them as ordinary store movements. No live payments."
      actions={[{ href: '/app/facilities/store', label: 'Store' }]}
    >
      <StorePacksBoard />
    </SchoolModuleShell>
  );
}
