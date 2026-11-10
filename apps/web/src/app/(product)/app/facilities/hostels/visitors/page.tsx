import { HostelsDeskPage } from '../hostels-desk-page';

export const dynamic = 'force-dynamic';

export default function HostelsVisitorsPage() {
  return (
    <HostelsDeskPage
      tab="visitors"
      title="Visitors Log"
      purpose="Sign visitors in and out of a hostel."
    />
  );
}
