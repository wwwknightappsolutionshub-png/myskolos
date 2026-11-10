import { loadControlCentre } from '../control-data';
import { BehaviourPointsClient } from './behaviour-client';

export const dynamic = 'force-dynamic';

export default async function ControlBehaviourPage() {
  const loaded = await loadControlCentre();
  if (!loaded.ok) return loaded.node;
  return <BehaviourPointsClient data={loaded.data} />;
}
