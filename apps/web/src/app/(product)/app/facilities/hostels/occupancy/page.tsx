import { HostelsDeskPage } from '../hostels-desk-page';

export const dynamic = 'force-dynamic';

export default function HostelsOccupancyPage() {
  return (
    <HostelsDeskPage
      tab="occupancy"
      title="Occupancy"
      purpose="Beds taken and free by room for the selected term. Assignment still fails closed when a room is full."
    />
  );
}
