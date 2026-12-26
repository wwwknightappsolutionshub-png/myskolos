import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../../cc-components';
import { WebhooksPanel } from './webhooks-panel';

export const dynamic = 'force-dynamic';

export default function PlatformWebhooksPage() {
  const group = getPlatformMenuGroup('services')!;
  return (
    <PlatformModuleShell
      group={group}
      kicker="Product management"
      title="Webhooks registry"
      purpose="Register outbound webhook endpoints for platform events. Target A limits targets to lab hosts; test delivery posts a signed lab ping."
      showRelated={false}
      showCatalogCoverage={false}
      actions={[
        { href: '/platform/services', label: 'Services' },
        { href: '/platform/operations', label: 'Operations' },
      ]}
    >
      <WebhooksPanel />
    </PlatformModuleShell>
  );
}