import { loadControlCentre } from '../control-data';
import { ReportCardSettingsClient } from './report-cards-client';

export const dynamic = 'force-dynamic';

export default async function ControlReportCardsPage() {
  const loaded = await loadControlCentre();
  if (!loaded.ok) return loaded.node;
  return <ReportCardSettingsClient data={loaded.data} />;
}
