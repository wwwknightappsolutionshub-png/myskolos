import { HostelsDeskPage } from '../hostels-desk-page';

export const dynamic = 'force-dynamic';

export default function HostelsIncidentsPage() {
  return (
    <HostelsDeskPage
      tab="incidents"
      title="Incident"
      purpose="Hostel incidents only. School admin is notified when one is filed."
    />
  );
}
