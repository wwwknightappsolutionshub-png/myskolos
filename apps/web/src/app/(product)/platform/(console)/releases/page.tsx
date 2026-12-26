import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
import { PlatformSection } from '../platform-desk';
import { PlatformMetricCard, PlatformMetricGrid } from '../platform-layout';
import { LiveCrudListPanel, RestrictedActionNote } from '../cc-live-panels';
import { MaintenanceWindowsPanel } from '../operations/maintenance-windows-panel';

export const dynamic = 'force-dynamic';

function readWebPackageVersion(): string | null {
  const candidates = [
    join(process.cwd(), 'package.json'),
    join(process.cwd(), 'apps', 'web', 'package.json'),
  ];
  for (const p of candidates) {
    if (!existsSync(p)) continue;
    try {
      const pkg = JSON.parse(readFileSync(p, 'utf8')) as { name?: string; version?: string };
      if (pkg.name === '@myskolos/web' || p.includes(`${join('apps', 'web')}`)) {
        return pkg.version ?? null;
      }
    } catch {
      /* ignore */
    }
  }
  return null;
}

export default function PlatformReleasesPage() {
  const group = getPlatformMenuGroup('releases')!;
  const version = readWebPackageVersion();

  return (
    <PlatformModuleShell
      group={group}
      kicker="Platform services"
      title="Releases"
      purpose="Version and acceptance evidence — documentation of releases, not unsafe deploy buttons."
      showRelated={false}
      showCatalogCoverage={false}
      actions={[
        { href: '/platform/readiness', label: 'Readiness' },
        { href: '/platform/docs', label: 'Docs', primary: true },
      ]}
      stats={[
        {
          label: 'Web package',
          value: version ?? 'Unavailable',
          note: '@myskolos/web',
          textValue: true,
        },
        {
          label: 'Channel',
          value: 'Local',
          note: 'Target A lab',
          textValue: true,
        },
        {
          label: 'Deploy UI',
          value: 'Blocked',
          note: '403 by design',
          textValue: true,
        },
      ]}
    >
      <div className="ms-plat-panel-stack ms-releases-page">
        <PlatformSection
          title="Application version"
          description="Package label where available — no CI deploy linkage claimed."
        >
          <PlatformMetricGrid>
            <PlatformMetricCard
              label="@myskolos/web"
              value={version ?? 'Unavailable'}
              note="Built web package"
              textValue
            />
            <PlatformMetricCard label="Channel" value="Local" note="Target A lab" textValue />
            <PlatformMetricCard label="Deploy from console" value="Blocked" note="403 by design" textValue />
          </PlatformMetricGrid>
        </PlatformSection>

        <MaintenanceWindowsPanel
          title="Maintenance windows & announcements"
          hint="Same control-plane store as Operations · operator-facing status only."
        />

        <LiveCrudListPanel
          sectionClassName="ms-plat-section--nested"
          title="Release history"
          hint="platform_release_records — documentation of releases, not deploy buttons"
          loadPath="/releases"
          listKey="releases"
          columns={[
            { key: 'versionLabel', label: 'Version' },
            { key: 'channel', label: 'Channel' },
            { key: 'acceptanceRef', label: 'Acceptance' },
            { key: 'releasedAt', label: 'Recorded' },
            { key: 'notes', label: 'Notes' },
          ]}
          createPath="/releases"
          createExpectedStatus={201}
          createDisclosureSummary="Record release"
          createSubmitLabel="Save release record"
          createExtra={{ channel: 'local' }}
          createFields={[
            { name: 'versionLabel', label: 'Version label', placeholder: version ?? '0.0.1-local' },
            { name: 'acceptanceRef', label: 'Acceptance ref', placeholder: 'docs/47' },
            { name: 'notes', label: 'Notes' },
          ]}
        />

        <RestrictedActionNote
          code="DEPLOY_RESTRICTED"
          message="Deploy and rollback are blocked from this console for safety."
        />
      </div>
    </PlatformModuleShell>
  );
}