import { Suspense } from 'react';
import { fetchPlatformMe } from '@/lib/platform-session';
import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell } from '../cc-components';
import { SupportGrantsPanel } from './support-grants-panel';

export const dynamic = 'force-dynamic';

export default async function PlatformSupportGrantsPage() {
  const me = await fetchPlatformMe();
  const group = getPlatformMenuGroup('grants')!;

  return (
    <PlatformModuleShell
      group={group}
      kicker="Access control"
      title="Support grants"
      purpose="Time-boxed, dual-control access to one school at a time. Default deny — approve, expire, or revoke with audit."
      actions={[
        { href: '/platform/security-audit', label: 'Security audit' },
        { href: '/platform/schools', label: 'Schools', primary: true },
      ]}
      showRelated={false}
    >
      <Suspense fallback={<p className="ms-ov-quiet">Loading support grants…</p>}>
        <SupportGrantsPanel currentAccountId={me?.accountId ?? ''} />
      </Suspense>
    </PlatformModuleShell>
  );
}