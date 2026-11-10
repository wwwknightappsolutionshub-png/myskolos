import { MedicsDeskPage } from '../medics-desk-page';

export const dynamic = 'force-dynamic';

export default function MedicsVaccinationsPage() {
  return (
    <MedicsDeskPage
      tab="vaccines"
      title="Vaccinations"
      purpose="School-wide register from recorded pupil files."
    />
  );
}
