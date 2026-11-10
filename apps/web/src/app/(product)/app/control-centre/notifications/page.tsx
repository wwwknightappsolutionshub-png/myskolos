import { loadControlCentre } from '../control-data';
import { NotificationsClient } from './notifications-client';

export const dynamic = 'force-dynamic';

export default async function ControlNotificationsPage() {
  const loaded = await loadControlCentre();
  if (!loaded.ok) return loaded.node;
  return <NotificationsClient data={loaded.data} />;
}
