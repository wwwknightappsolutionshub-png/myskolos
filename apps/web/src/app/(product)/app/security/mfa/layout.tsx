import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { headers } from 'next/headers';
import { fetchMeServer } from '@/lib/server-api';

export const dynamic = 'force-dynamic';

/**
 * Enrollment page is reachable with enrollment_required sessions.
 * Fully authenticated users with MFA already enabled are sent home.
 */
export default async function MfaEnrollLayout({ children }: { children: ReactNode }) {
  const me = await fetchMeServer();
  if (!me) redirect('/welcome?next=/app/security/mfa');
  if (me.mfaEnabled && me.authLevel === 'full') {
    redirect('/app');
  }
  // Prevent open access to other app routes while enrollment is pending:
  // non-enroll pages under /app still render the restricted shell; deep links
  // to business APIs remain denied by Nest requirePrincipal.
  const h = await headers();
  void h;
  return children;
}
