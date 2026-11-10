import { HostelsDeskPage } from '../hostels-desk-page';

export const dynamic = 'force-dynamic';

export default function HostelsBoysPage() {
  return (
    <HostelsDeskPage
      tab="boys"
      title="Boys Only"
      purpose="Boarders in boys hostels for the selected term."
    />
  );
}
