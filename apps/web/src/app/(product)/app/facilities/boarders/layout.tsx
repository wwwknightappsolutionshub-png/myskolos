import type { ReactNode } from 'react';
import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { storekeeperOffFacility } from '@/lib/staff-desk';

export default async function BoardersLayout({ children }: { children: ReactNode }) {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  if (storekeeperOffFacility(me.roles)) {
    return <Alert tone="error">Boarders are not available for the storekeeper role.</Alert>;
  }
  return children;
}
