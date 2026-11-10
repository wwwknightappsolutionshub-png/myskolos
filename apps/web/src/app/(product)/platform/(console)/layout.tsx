import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import {
  fetchPlatformMe,
  platformNeedsMfaEnrollment,
} from '@/lib/platform-session';
import { PlatformNav } from './platform-nav';
import { PlatformSessionBar } from './session-bar';
import { PlatformShell } from './platform-shell';
import '../platform-console.css';

export const dynamic = 'force-dynamic';

/**
 * Platform Control Centre shell.
 * Expandable labelled rail + compact header; content stays wide for operational tables.
 */
export default async function PlatformConsoleLayout({ children }: { children: ReactNode }) {
  const me = await fetchPlatformMe();
  if (!me) redirect('/platform/login');
  if (platformNeedsMfaEnrollment(me)) redirect('/platform/security/mfa');

  return (
    <PlatformShell
      nav={<PlatformNav />}
      topbar={
        <PlatformSessionBar
          email={me.email}
          accountId={me.accountId}
          mfaEnabled={Boolean(me.mfaEnabled)}
        />
      }
    >
      {children}
    </PlatformShell>
  );
}
