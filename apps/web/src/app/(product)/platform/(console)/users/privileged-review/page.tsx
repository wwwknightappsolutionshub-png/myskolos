import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../../cc-components';
import { PrivilegedReviewPanel } from './privileged-review-panel';

export const dynamic = 'force-dynamic';

export default function PlatformPrivilegedReviewPage() {
  const group = getPlatformMenuGroup('users')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Access & people"
      title="Privileged-access review"
      purpose="Review platform-operator access changes and sessions. This is not a school-user directory and does not invent a role editor."
      showRelated={false}
      showCatalogCoverage={false}
      actions={[
        { href: '/platform/users', label: 'Platform users' },
        { href: '/platform/support-grants', label: 'Support grants' },
        { href: '/platform/security-audit/history', label: 'Operator audit' },
      ]}
    >
      <PrivilegedReviewPanel />
    </PlatformModuleShell>
  );
}