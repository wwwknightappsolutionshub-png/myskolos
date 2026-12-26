import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
import { ReadinessWorkspace, READINESS_ROWS } from './readiness-workspace';

export const dynamic = 'force-dynamic';

export default function PlatformReadinessPage() {
  const group = getPlatformMenuGroup('readiness')!;
  const deferred = READINESS_ROWS.filter((row) =>
    /DEFERRED|BLOCKED|OPEN|PARTIAL/i.test(row.status),
  ).length;

  return (
    <PlatformModuleShell
      group={group}
      kicker="Platform control centre"
      title="TODOs & readiness"
      purpose={group.purpose}
      showRelated={false}
      showCatalogCoverage={false}
      actions={[
        { href: '/platform/docs', label: 'Documentation', primary: true },
        { href: '/platform/backup', label: 'Backup & recovery' },
        { href: '/platform/operations', label: 'Operations' },
      ]}
      stats={[
        {
          label: 'Tracked tasks',
          value: String(READINESS_ROWS.length),
          note: 'Handbook summary',
          textValue: true,
        },
        {
          label: 'Open / partial',
          value: String(deferred),
          note: 'Not auto-blockers',
          textValue: true,
        },
        {
          label: 'Class lanes',
          value: String(group.tools.length),
          note: 'Catalog map',
          textValue: true,
        },
      ]}
    >
      <ReadinessWorkspace group={group} />
    </PlatformModuleShell>
  );
}