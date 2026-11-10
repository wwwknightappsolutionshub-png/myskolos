import { loadControlCentre } from '../control-data';
import { DataProtectionClient } from './data-protection-client';

export const dynamic = 'force-dynamic';

export default async function ControlDataProtectionPage() {
  const loaded = await loadControlCentre();
  if (!loaded.ok) return loaded.node;
  return <DataProtectionClient data={loaded.data} />;
}
