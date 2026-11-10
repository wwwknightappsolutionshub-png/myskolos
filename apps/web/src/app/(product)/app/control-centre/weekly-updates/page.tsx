import { loadControlCentre } from '../control-data';
import { WeeklyUpdatesClient } from './weekly-updates-client';

export const dynamic = 'force-dynamic';

export default async function WeeklyUpdatesPage() {
  const loaded = await loadControlCentre();
  if (!loaded.ok) return loaded.node;
  return <WeeklyUpdatesClient data={loaded.data} />;
}
