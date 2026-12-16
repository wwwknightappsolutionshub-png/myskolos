import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
import { SupportDeskPanel } from './support-desk-panel';

export const dynamic = 'force-dynamic';

export default function PlatformSupportDeskPage() {
  const group = getPlatformMenuGroup('grants')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Platform administration"
      title="Help desk"
      purpose="Support tickets, knowledge base and FAQs on the control plane. School metadata and operator text only — not pupil records (ADR-017 B4)."
      actions={[
        { href: '/platform/support-grants', label: 'Support grants' },
        { href: '/platform', label: 'Overview', primary: true },
      ]}
    >
      <SupportDeskPanel />
    </PlatformModuleShell>
  );
}