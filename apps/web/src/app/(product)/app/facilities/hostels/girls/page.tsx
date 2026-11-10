import { HostelsDeskPage } from '../hostels-desk-page';

export const dynamic = 'force-dynamic';

export default function HostelsGirlsPage() {
  return (
    <HostelsDeskPage
      tab="girls"
      title="Girls Only"
      purpose="Boarders in girls hostels for the selected term."
    />
  );
}
