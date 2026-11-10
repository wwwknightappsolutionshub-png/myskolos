import { HostelsDeskPage } from '../hostels-desk-page';

export const dynamic = 'force-dynamic';

export default function HostelsMastersPage() {
  return (
    <HostelsDeskPage
      tab="masters"
      title="House Masters"
      purpose="Staff assigned to a hostel. Each house master can belong to one hostel only."
    />
  );
}
