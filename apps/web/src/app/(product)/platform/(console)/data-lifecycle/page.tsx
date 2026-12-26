import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
import { LiveCrudListPanel, RestrictedActionNote } from '../cc-live-panels';
import { PlatformDeskCallout } from '../platform-desk';

export const dynamic = 'force-dynamic';

export default function PlatformDataLifecyclePage() {
  const group = getPlatformMenuGroup('data-lifecycle')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Security & trust"
      title="Data lifecycle"
      purpose="Export, deletion, and offboarding requests with audit. Deletion stays blocked until safeguards exist."
      showRelated={false}
      showCatalogCoverage={false}
      actions={[
        { href: '/platform/privacy', label: 'Privacy' },
        { href: '/platform/backup', label: 'Backup', primary: true },
      ]}
    >
      <PlatformDeskCallout>
        Requests persist with audit. Export can progress; deletion and offboarding stay{' '}
        <code>blocked_pending_safeguards</code> until retention/recovery approvals exist. No pupil
        content is shown here.
      </PlatformDeskCallout>
      <LiveCrudListPanel
        title="Lifecycle requests"
        hint="Export, deletion and offboarding requests"
        loadPath="/data-lifecycle"
        listKey="requests"
        columns={[
          { key: 'tenantSlug', label: 'School' },
          { key: 'requestType', label: 'Type' },
          { key: 'status', label: 'Status' },
          { key: 'reason', label: 'Reason' },
          { key: 'createdAt', label: 'Created' },
        ]}
        createPath="/data-lifecycle"
        createExpectedStatus={201}
        createDisclosureSummary="Submit new request"
        createLead="Creates an auditable lifecycle row. Deletion and offboarding stay API-gated until retention and recovery safeguards exist."
        createSubmitLabel="Create request"
        createFields={[
          { name: 'tenantId', label: 'School tenant UUID' },
          {
            name: 'requestType',
            label: 'Request type',
            placeholder: 'export, deletion, or offboarding',
          },
          { name: 'reason', label: 'Reason (audited)' },
        ]}
      />
      <RestrictedActionNote
        code="DLR_RESTRICTED"
        message="Approving deletion/offboarding to completed/in_progress is rejected by the API until safeguards exist."
      />
    </PlatformModuleShell>
  );
}
