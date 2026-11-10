import { MedicsDeskPage } from '../medics-desk-page';

export const dynamic = 'force-dynamic';

export default function MedicsSickbayPage() {
  return (
    <MedicsDeskPage
      tab="sickbay"
      title="Sickbay"
      purpose="Day log, medicines used, and send-home notices."
    />
  );
}
