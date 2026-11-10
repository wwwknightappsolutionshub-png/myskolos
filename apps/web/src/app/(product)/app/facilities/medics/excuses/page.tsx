import { MedicsDeskPage } from '../medics-desk-page';

export const dynamic = 'force-dynamic';

export default function MedicsExcusesPage() {
  return (
    <MedicsDeskPage
      tab="excuses"
      title="PE excuses"
      purpose="Games excuses and return-to-class notices for form teachers."
    />
  );
}
