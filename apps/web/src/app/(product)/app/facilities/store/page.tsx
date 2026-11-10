import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { StoreClient } from './store-client';

export const dynamic = 'force-dynamic';

export default async function StorePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const { tab } = await searchParams;
  const assets = tab === 'assets';
  return (
    <SchoolModuleShell
      title={assets ? 'Assets' : 'Store'}
      purpose={
        assets
          ? 'Register school equipment with a unique tag. Allocate, track, and dispose without deleting the record. Does not post the ledger or depreciate cost.'
          : 'Uniforms, books, stationery and everything else the school keeps in its store.'
      }
    >
      <StoreClient initialTab={tab} />
    </SchoolModuleShell>
  );
}
