import { loadControlCentre } from '../control-data';
import { PlanClient } from './plan-client';

export const dynamic = 'force-dynamic';

export default async function ControlPlanPage() {
  const loaded = await loadControlCentre();
  if (!loaded.ok) return loaded.node;
  return <PlanClient data={loaded.data} />;
}
