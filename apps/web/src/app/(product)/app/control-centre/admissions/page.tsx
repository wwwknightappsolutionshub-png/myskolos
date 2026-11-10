import { loadControlCentre } from '../control-data';
import { AdmissionsSettingsClient } from './admissions-client';

export const dynamic = 'force-dynamic';

export default async function ControlAdmissionsPage() {
  const loaded = await loadControlCentre();
  if (!loaded.ok) return loaded.node;
  return <AdmissionsSettingsClient data={loaded.data} />;
}
