import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../../cc-components';
import { AdminAuditHistoryPanel } from './admin-audit-history-panel';

export const dynamic = 'force-dynamic';

export default function PlatformAdminAuditHistoryPage() {
  const group = getPlatformMenuGroup('security-audit')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Security & trust"
      title="Administrative audit history"
      purpose="Filter control-plane audit_events with server-side pagination. Sensitive meta keys are redacted. Empty means no matching rows."
      showRelated={false}
      showCatalogCoverage={false}
      actions={[
        { href: '/platform/security-audit', label: 'Security & audit' },
        { href: '/platform/support-grants', label: 'Support grants' },
      ]}
    >
      <AdminAuditHistoryPanel />
    </PlatformModuleShell>
  );
}