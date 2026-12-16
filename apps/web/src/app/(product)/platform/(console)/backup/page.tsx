import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
import { LiveCrudListPanel, RestrictedActionNote } from '../cc-live-panels';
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
      actions={[
        { href: '/platform/backup/drills', label: 'Restore drills', primary: true },
        { href: '/platform/data-lifecycle', label: 'Data lifecycle' },
      ]}
    >
      <p className="ms-desk-note">
        A row starts as metadata only. Created means a local file was hashed by the server.
        Integrity-checked means that file was read again. Restored means an isolated restore succeeded.
        A checksum alone is not proof the backup can be recovered. This is not Contabo off-host recovery.
      </p>
      <HostingReadinessPanel />
      <LiveCrudListPanel
        title="Backup inventory"
        hint="Recorded backup sets for this environment"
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
        createFields={[
          { name: 'label', label: 'Label', placeholder: 'lab-control-daily' },
          { name: 'scope', label: 'Scope', placeholder: 'control_plane' },
          { name: 'notes', label: 'Notes' },
        ]}
      />
      <RestrictedActionNote
        code="RESTORE_RESTRICTED"
        message="Restore actions stay blocked without an approved drill workflow, dual-control, and destination evidence."
      />
    </PlatformModuleShell>
  );
}
