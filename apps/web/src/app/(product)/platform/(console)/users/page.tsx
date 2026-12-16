import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell, ToolCard } from '../cc-components';
import { LiveAccountsPanel, LiveAuditPanel } from '../cc-live-panels';

export const dynamic = 'force-dynamic';

export default function PlatformUsersPage() {
  const group = getPlatformMenuGroup('users')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Access & people"
      title="Platform users"
      purpose="Control-plane administrators only. School pupil and finance records stay behind OD-13 support grants."
      actions={[
        { href: '/platform/users/privileged-review', label: 'Privileged review' },
        { href: '/platform/support-grants', label: 'Support grants' },
        { href: '/platform/security-audit', label: 'Security audit', primary: true },
      ]}
    >
      <p className="ms-desk-note">
        Platform administrators do not automatically see school pupil or finance records. No separate
        Platform Provider role is invented. Suspend/activate persists on platform accounts and revokes
        sessions when suspended.
      </p>
      <LiveAccountsPanel />
      <ToolCard tool={group.tools.find((t) => t.id === 'roles')!}>
        <ul className="ms-cc-bullets">
          <li>Control-plane session is separate from school-local accounts (OD-02).</li>
          <li>Identity uniqueness is enforced per realm — not a global school-user directory.</li>
        </ul>
      </ToolCard>
      <LiveAuditPanel
        actionPrefix="platform.account."
        title="Account audit"
        hint="Filtered to platform.account.* · 10 per page"
      />
    </PlatformModuleShell>
  );
}
