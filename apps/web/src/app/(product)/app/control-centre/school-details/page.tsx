import { loadControlCentre } from '../control-data';
import { SchoolDetailsClient } from './school-details-client';

export const dynamic = 'force-dynamic';

export default async function ControlSchoolDetailsPage() {
  const loaded = await loadControlCentre();
  if (!loaded.ok) return loaded.node;
  return <SchoolDetailsClient data={loaded.data} />;
}
