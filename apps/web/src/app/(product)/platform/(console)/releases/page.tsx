import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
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
      <section className="ms-desk-panel">
        <header className="ms-desk-panel-head">
          <div>
            <h2>Application version</h2>
            <p>Package label where available — no CI deploy linkage claimed</p>
          </div>
        </header>
        <dl className="ms-desk-profile-grid">
          <div className="ms-desk-metric">
            <dt>@myskolos/web</dt>
            <dd>{version ?? 'Unavailable'}</dd>
          </div>
        </dl>
      </section>
      <MaintenanceWindowsPanel
        title="Maintenance windows & announcements"
        hint="Same control-plane store as Operations · GET/POST /platform/cc/operations/maintenance"
      />
      <LiveCrudListPanel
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
    </PlatformModuleShell>
  );
}
