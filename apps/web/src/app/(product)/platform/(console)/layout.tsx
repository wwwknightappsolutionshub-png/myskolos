import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import {
  fetchPlatformMe,
  platformNeedsMfaEnrollment,
} from '@/lib/platform-session';
import { PlatformNav } from './platform-nav';
import { PlatformShell } from './platform-shell';
import '../platform-console.css';
import '../platform-console.enterprise.css';
import { SessionIdleMonitor } from '@/components/session-idle-monitor';

export const dynamic = 'force-dynamic';

/**
 * Platform Control Centre shell.
 * Expandable labelled rail + compact header; content stays wide for operational tables.
 */
export default async function PlatformConsoleLayout({ children }: { children: ReactNode }) {
  const me = await fetchPlatformMe();
  if (!me) redirect('/engine/welcome');
  if (platformNeedsMfaEnrollment(me)) redirect('/platform/security/mfa');

  const sessionIdleMinutes = Number(process.env.SESSION_IDLE_TIMEOUT_MINUTES ?? 5);

  return (
    <PlatformShell
      nav={<PlatformNav />}
      sessionEmail={me.email}
      sessionAccountId={me.accountId}
      sessionMfaEnabled={Boolean(me.mfaEnabled)}
    >
      <SessionIdleMonitor
        idleMinutes={sessionIdleMinutes}
        logoutPath="/platform/auth/logout"
        signInPath="/engine/welcome"
      />
      {children}
    </PlatformShell>
  );
}
