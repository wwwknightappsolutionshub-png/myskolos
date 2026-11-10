import { MedicsDeskPage } from '../medics-desk-page';

export const dynamic = 'force-dynamic';

export default function MedicsBehaviourPage() {
  return (
    <MedicsDeskPage
      tab="behaviour"
      title="Behaviour"
      purpose="Incidents and discipline waiting for a school-admin decision."
    />
  );
}
