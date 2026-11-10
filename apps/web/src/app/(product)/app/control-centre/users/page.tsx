import { loadControlCentre } from '../control-data';
import { ControlUsersClient } from './users-client';

export const dynamic = 'force-dynamic';

export default async function ControlUsersPage() {
  const loaded = await loadControlCentre();
  if (!loaded.ok) return loaded.node;
  return <ControlUsersClient data={loaded.data} />;
}
