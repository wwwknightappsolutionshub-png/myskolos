import { loadControlCentre } from '../control-data';
import { AdmissionNumbersClient } from './admission-numbers-client';

export const dynamic = 'force-dynamic';

export default async function ControlAdmissionNumbersPage() {
  const loaded = await loadControlCentre();
  if (!loaded.ok) return loaded.node;
  return <AdmissionNumbersClient data={loaded.data} />;
}
