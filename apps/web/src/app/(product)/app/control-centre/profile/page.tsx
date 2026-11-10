import { loadControlCentre } from '../control-data';
import { ProfileClient } from './profile-client';

export const dynamic = 'force-dynamic';

export default async function ControlProfilePage() {
  const loaded = await loadControlCentre();
  if (!loaded.ok) return loaded.node;
  return <ProfileClient data={loaded.data} />;
}
