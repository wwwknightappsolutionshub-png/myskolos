import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
import { LiveCrudListPanel } from '../cc-live-panels';
import { PlatformDeskCallout } from '../platform-desk';

export const dynamic = 'force-dynamic';

export default function PlatformPrivacyPage() {
  const group = getPlatformMenuGroup('privacy')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Security & trust"
      title="Privacy & compliance"
      purpose="Operational task metadata for privacy work — not legal certifications or DPA completion claims."
      showRelated={false}
      showCatalogCoverage={false}
      actions={[
        { href: '/platform/privacy/dpa', label: 'DPA follow-up', primary: true },
        { href: '/platform/data-lifecycle', label: 'Data lifecycle' },
      ]}
    >
      <div className="ms-plat-panel-stack ms-privacy-page">
        <PlatformDeskCallout className="ms-plat-callout--scope">
          Tracking rows are operational task metadata — not legal certifications or NDPA claims.
          Outstanding approvals stay open until owner evidence exists.
        </PlatformDeskCallout>
        <LiveCrudListPanel
          sectionClassName="ms-plat-section--after-callout"
          title="Privacy & compliance records"
          hint="Open decisions, evidence pointers, and status — stored on the control plane."
          loadPath="/privacy"
          listKey="records"
          columns={[
            { key: 'title', label: 'Title' },
            { key: 'recordType', label: 'Type' },
            { key: 'status', label: 'Status' },
            { key: 'jurisdiction', label: 'Jurisdiction' },
            { key: 'evidenceRef', label: 'Evidence' },
          ]}
          createPath="/privacy"
          createExpectedStatus={201}
          createExtra={{ recordType: 'open_decision', status: 'open' }}
          createDisclosureSummary="Add record"
          createLead="Creates a tracking row for privacy or compliance follow-up. This does not publish legal advice or mark a DPA complete."
          createSubmitLabel="Save record"
          createFields={[
            { name: 'title', label: 'Title' },
            {
              name: 'evidenceRef',
              label: 'Evidence ref (doc path)',
              placeholder: 'docs/17-open-decisions.md',
            },
            { name: 'notes', label: 'Notes' },
          ]}
        />
      </div>
    </PlatformModuleShell>
  );
}
