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
      showRelated={false}
      showCatalogCoverage={false}
      actions={[
        { href: '/platform/configuration/history', label: 'Change history' },
        { href: '/platform/email', label: 'Email settings' },
        { href: '/platform/operations', label: 'Operations', primary: true },
      ]}
    >
      <div className="ms-plat-panel-stack ms-config-page">
        <LiveConfigPanel />
        <LiveAuditPanel
          actionPrefix="platform.config."
          title="Configuration audit"
          hint="Filtered to platform.config.* · 10 per page"
        />
      </div>
    </PlatformModuleShell>
  );
}