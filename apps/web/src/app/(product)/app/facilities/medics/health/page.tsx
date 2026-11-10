import { MedicsDeskPage } from '../medics-desk-page';

export const dynamic = 'force-dynamic';

export default function MedicsHealthRosterPage() {
  return (
    <MedicsDeskPage
      tab="health"
      title="Health"
      purpose="Pupil health files. Teachers see the emergency card only."
    />
  );
}
