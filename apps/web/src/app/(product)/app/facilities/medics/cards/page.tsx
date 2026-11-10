import { MedicsDeskPage } from '../medics-desk-page';

export const dynamic = 'force-dynamic';

export default function MedicsCardsPage() {
  return (
    <MedicsDeskPage
      tab="cards"
      title="Allergy cards"
      purpose="Allergies and chronic conditions for teachers and clinic staff."
    />
  );
}
