import { HostelsDeskPage } from '../hostels-desk-page';

export const dynamic = 'force-dynamic';

export default function HostelsListPage() {
  return (
    <HostelsDeskPage
      tab="list"
      title="House Lists"
      purpose="Houses, rooms, fees and who lives there."
    />
  );
}
