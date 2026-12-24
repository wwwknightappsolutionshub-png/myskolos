import { Suspense } from 'react';
import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
import { PlatformMessagingClient } from './messaging-client';
import { ChannelProvisionPanel } from './channel-provision';

export const dynamic = 'force-dynamic';

/**
 * Platform messaging desk — operator↔school-admin chat + in-app broadcasts.
 * Wave 7: lab SMS outbox + generic adapters. Live vendor still OD-09 OPEN.
 */
export default function PlatformMessagingPage() {
  const group = getPlatformMenuGroup('schools')!;

  return (
    <PlatformModuleShell
      group={group}
      kicker="School network"
      title="Messaging"
      purpose="School-admin conversations, in-app notices, and SMS/WhatsApp provision (lab outbox or adapters). Lab outbox is not proof of phone delivery."
      actions={[
        { href: '/platform/schools', label: 'Schools' },
        { href: '/platform/email', label: 'Email delivery', primary: true },
      ]}
      showRelated={false}
    >
      <ChannelProvisionPanel />
      <Suspense fallback={<p className="ms-ov-quiet">Loading messaging desk…</p>}>
        <PlatformMessagingClient />
      </Suspense>
    </PlatformModuleShell>
  );
}