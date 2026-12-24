import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell, ToolCard } from '../cc-components';
import { LiveAuditPanel } from '../cc-live-panels';
import { PlatformDeskCallout, PlatformDeskCategory, PlatformDeskDisclosure } from '../platform-desk';

export const dynamic = 'force-dynamic';

export default function PlatformSecurityAuditPage() {
  const group = getPlatformMenuGroup('security-audit')!;
  const investigation = group.tools.find((t) => t.id === 'investigation');

  return (
    <PlatformModuleShell
      group={group}
      kicker="Security & trust"
      title="Security & audit"
      purpose="Browse control-plane audit events. An empty list means no matching rows — not a fabricated all-clear."
      actions={[
        { href: '/platform/security-audit/denials', label: 'Denials & grants' },
        { href: '/platform/security-audit/history', label: 'Operator history' },
        { href: '/platform/support-grants', label: 'Support grants' },
        { href: '/platform/readiness', label: 'Readiness', primary: true },
      ]}
    >
      <PlatformDeskCallout>
        Live viewer shows the newest control-plane audit events (10 per page). Auth-denial SIEM and
        investigation cases are not connected yet — see coverage gaps in Context &amp; shortcuts below.
      </PlatformDeskCallout>

      <PlatformDeskCategory
        title="Audit streams"
        description="Newest actions first — refresh to re-query"
      >
        <LiveAuditPanel
          title="All audit events"
          hint="Newest control-plane actions · 10 per page"
          showAllLink={false}
          pageSize={10}
        />
        <PlatformDeskDisclosure summary="Support-grant &amp; break-glass audit rows">
          <LiveAuditPanel
            actionPrefix="support_grant"
            title="Support-grant & break-glass"
            hint="Filtered to support_grant* actions · 10 per page"
            showAllLink={false}
            pageSize={10}
          />
        </PlatformDeskDisclosure>
      </PlatformDeskCategory>

      {investigation ? (
        <PlatformDeskDisclosure summary="Investigation workspace (catalog)">
          <ToolCard tool={investigation} />
        </PlatformDeskDisclosure>
      ) : null}
    </PlatformModuleShell>
  );
}