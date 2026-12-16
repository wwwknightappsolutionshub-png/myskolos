import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../../cc-components';
import { SecurityDenialsPanel } from './security-denials-panel';

export const dynamic = 'force-dynamic';

export default function PlatformSecurityDenialsPage() {
  const group = getPlatformMenuGroup('security-audit')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Security & trust"
      title="Denials & grant audit"
      purpose="Failed platform logins, support-grant history, and simple burst flags. School login denials stay in each school database. This is not a SIEM."
      actions={[
        { href: '/platform/security-audit', label: 'Security & audit' },
        { href: '/platform/security-audit/history', label: 'Operator audit' },
        { href: '/platform/support-grants', label: 'Support grants' },
      ]}
    >
      <SecurityDenialsPanel />
    </PlatformModuleShell>
  );
}