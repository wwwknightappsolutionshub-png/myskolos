import { HostelsDeskPage } from '../hostels-desk-page';

export const dynamic = 'force-dynamic';

export default function HostelsLeavePage() {
  return (
    <HostelsDeskPage
      tab="leave"
      title="Leave-Out"
      purpose="Record and follow approved leave-outs."
    />
  );
}
