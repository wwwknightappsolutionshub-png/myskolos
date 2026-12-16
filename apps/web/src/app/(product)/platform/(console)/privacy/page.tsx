import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
import { LiveCrudListPanel } from '../cc-live-panels';

export const dynamic = 'force-dynamic';

export default function PlatformPrivacyPage() {
  const group = getPlatformMenuGroup('privacy')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Security & trust"
      title="Privacy & compliance"
      purpose="Operational task metadata for privacy work — not legal certifications or DPA completion claims."
      actions={[
        { href: '/platform/privacy/dpa', label: 'DPA follow-up', primary: true },
        { href: '/platform/data-lifecycle', label: 'Data lifecycle' },
      ]}
    >
      <p className="ms-desk-note">
        Tracking records are operational task metadata — not legal certifications. Outstanding
        approvals stay open until owner evidence exists.
      </p>
      <LiveCrudListPanel
        title="Privacy & compliance records"
        hint="Persisted platform_privacy_records"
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
    </PlatformModuleShell>
  );
}
