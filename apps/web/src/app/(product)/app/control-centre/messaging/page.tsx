import { loadControlCentre } from '../control-data';
import { MessagingRolesClient } from './messaging-client';

export const dynamic = 'force-dynamic';

export default async function ControlMessagingPage() {
  const loaded = await loadControlCentre();
  if (!loaded.ok) return loaded.node;
  return <MessagingRolesClient data={loaded.data} />;
}
