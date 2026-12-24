import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
import { LiveCrudListPanel } from '../cc-live-panels';
import { PlatformDeskCallout } from '../platform-desk';

export const dynamic = 'force-dynamic';

export default function PlatformServicesPage() {
  const group = getPlatformMenuGroup('services')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Platform services"
      title="Services"
      purpose="Shared platform services schools consume — email, modules, and worker receipts. Device push stays deferred."
      actions={[
        { href: '/platform/services/flags', label: 'Feature flags' },
        { href: '/platform/email', label: 'Email delivery' },
        { href: '/platform/configuration', label: 'Configuration', primary: true },
      ]}
    >
      <PlatformDeskCallout>
        Configure password-reset mail on Email delivery. SMS/push vendors remain deferred (OD-09) —
        in-app notifications are the live channel for Target A.
      </PlatformDeskCallout>
      <LiveCrudListPanel
        title="Module catalogue"
        hint="platform_module_catalogue (seeded + queryable)"
        loadPath="/modules"
        listKey="modules"
        columns={[
          { key: 'name', label: 'Module' },
          { key: 'pilotPosture', label: 'Pilot posture' },
          { key: 'available', label: 'Available' },
        ]}
      />
      <LiveCrudListPanel
        title="Worker receipts"
        hint="Queue/job outcomes recorded in control plane"
        loadPath="/workers/receipts"
        listKey="receipts"
        columns={[
          { key: 'jobType', label: 'Type' },
          { key: 'outcome', label: 'Outcome' },
          { key: 'createdAt', label: 'Created' },
        ]}
      />
    </PlatformModuleShell>
  );
}
