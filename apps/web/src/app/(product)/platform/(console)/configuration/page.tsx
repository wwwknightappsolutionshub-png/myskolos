import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
import { LiveConfigPanel, LiveAuditPanel } from '../cc-live-panels';

export const dynamic = 'force-dynamic';

export default function PlatformConfigurationPage() {
  const group = getPlatformMenuGroup('configuration')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Platform services"
      title="Configuration"
      purpose="Approved platform-wide settings. Secrets stay in env/secret refs — never echoed in the UI."
      actions={[
        { href: '/platform/configuration/history', label: 'Change history' },
        { href: '/platform/email', label: 'Email settings' },
        { href: '/platform/operations', label: 'Operations', primary: true },
      ]}
    >
      <p className="ms-desk-note">
        Mutable email delivery lives on the Email settings page. This registry only accepts non-secret
        public keys; the API rejects password/token values.
      </p>
      <LiveConfigPanel />
      <LiveAuditPanel
        actionPrefix="platform.config."
        title="Configuration audit"
        hint="Filtered to platform.config.* · 10 per page"
      />
    </PlatformModuleShell>
  );
}
