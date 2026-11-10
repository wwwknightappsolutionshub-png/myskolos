import { MedicsDeskPage } from '../medics-desk-page';

export const dynamic = 'force-dynamic';

export default function MedicsCupboardPage() {
  return (
    <MedicsDeskPage
      tab="cupboard"
      title="First-aid cupboard"
      purpose="Medicines and first-aid items on hand. Quantities cannot go below zero."
    />
  );
}
