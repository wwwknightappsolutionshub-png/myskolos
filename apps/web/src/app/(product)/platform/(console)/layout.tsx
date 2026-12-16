import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import {
  fetchPlatformMe,
  platformNeedsMfaEnrollment,
} from '@/lib/platform-session';
import { PlatformNav } from './platform-nav';
import { PlatformShell } from './platform-shell';
import '../platform-console.css';

export const dynamic = 'force-dynamic';

/**
 * Platform Control Centre shell.
 * Expandable labelled rail + compact header; content stays wide for operational tables.
 */
export default async function PlatformConsoleLayout({ children }: { children: ReactNode }) {
  const me = await fetchPlatformMe();
  if (!me) redirect('/engine/welcome');
  if (platformNeedsMfaEnrollment(me)) redirect('/platform/security/mfa');

  return (
    <PlatformShell
      nav={<PlatformNav />}
      sessionEmail={me.email}
      sessionAccountId={me.accountId}
      sessionMfaEnabled={Boolean(me.mfaEnabled)}
    >
      {children}
    </PlatformShell>
  );
}
