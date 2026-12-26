import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
import { LiveCrudListPanel, RestrictedActionNote } from '../cc-live-panels';
import { PlatformDeskCallout, PlatformSection } from '../platform-desk';
import { HostingReadinessPanel } from '../hosting-readiness-panel';

export const dynamic = 'force-dynamic';

export default function PlatformBackupPage() {
  const group = getPlatformMenuGroup('backup')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Platform services"
      title="Backup & recovery"
      purpose="Lab backup metadata only. Contabo destination SKU/region/keys remain deferred — not production DR evidence."
      showRelated={false}
      showCatalogCoverage={false}
      actions={[
        { href: '/platform/backup/drills', label: 'Restore drills', primary: true },
        { href: '/platform/data-lifecycle', label: 'Data lifecycle' },
      ]}
    >
      <div className="ms-plat-panel-stack ms-backup-page">
        <PlatformDeskCallout className="ms-plat-callout--scope">
          Backup rows are <strong>metadata plus lab artifacts</strong>, not proof of off-host recovery.
          <strong> Created</strong> means the server hashed a local file;
          <strong> integrity-checked</strong> means it was read again;
          <strong> restored</strong> means an isolated lab restore succeeded. A checksum alone does not
          prove you can recover in production.
        </PlatformDeskCallout>

        <HostingReadinessPanel className="ms-plat-section--after-callout" />

        <LiveCrudListPanel
          sectionClassName="ms-plat-section--nested"
          title="Backup inventory"
          hint="Recorded backup sets for this environment — register lab sets; restore stays restricted."
          loadPath="/backups"
          listKey="backups"
          columns={[
            { key: 'label', label: 'Set' },
            { key: 'scope', label: 'Scope' },
            { key: 'takenAt', label: 'Taken' },
            { key: 'artifactStatus', label: 'Status' },
            { key: 'recoverable', label: 'Restored' },
          ]}
          createPath="/backups"
          createExpectedStatus={201}
          createDisclosureSummary="Register backup set"
          createLead="Adds inventory metadata for this lab environment. Does not run restore or copy to Contabo."
          createSubmitLabel="Save backup record"
          createFields={[
            { name: 'label', label: 'Label', placeholder: 'lab-control-daily' },
            { name: 'scope', label: 'Scope', placeholder: 'control_plane' },
            { name: 'notes', label: 'Notes' },
          ]}
        />

        <PlatformSection
          className="ms-plat-section--nested"
          title="Restore policy"
          description="Console restore and production DR claims stay blocked until drills and destination evidence exist."
        >
          <RestrictedActionNote
            code="RESTORE_RESTRICTED"
            message="Restore actions stay blocked without an approved drill workflow, dual-control, and destination evidence."
          />
        </PlatformSection>
      </div>
    </PlatformModuleShell>
  );
}