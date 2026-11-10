import { loadControlCentre } from '../control-data';
import { AiUsageClient } from './ai-usage-client';

export const dynamic = 'force-dynamic';

export default async function ControlAiUsagePage() {
  const loaded = await loadControlCentre();
  if (!loaded.ok) return loaded.node;
  return <AiUsageClient data={loaded.data} />;
}
