import Link from 'next/link';
import { Alert } from '@myskolos/ui';
import { fetchMeServer } from '@/lib/server-api';
import { CtrlCard, CtrlPage } from '../ctrl-kit';
import { SchoolAuditLog } from './audit-log-client';

export const dynamic = 'force-dynamic';

export default async function ControlSecurityPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  if (!me.roles.includes('school_admin')) {
    return <Alert tone="error">school_admin is required to open Control Centre.</Alert>;
  }
  const enrolled = Boolean(me.mfaEnabled);

  return (
    <CtrlPage
      title="Security"
      detail="Two-factor authentication and the school audit log."
    >
      <CtrlCard>
        <div className="ms-ccpg-row">
          <div>
            <strong>{enrolled ? 'Authenticator is on' : 'Authenticator is not set up'}</strong>
            <p className="ms-ccpg-muted">
              {enrolled
                ? 'This school account already asks for a code from your authenticator app at sign-in. The enrol page is only for the first setup, so it will not open again while two-factor is on.'
                : 'Add an authenticator app to this school account. You will need a 6-digit code at every sign-in.'}
            </p>
          </div>
          {enrolled ? null : (
            <Link className="ms-led-primary" href="/app/security/mfa">
              Set up authenticator
            </Link>
          )}
        </div>
      </CtrlCard>
      <SchoolAuditLog />
    </CtrlPage>
  );
}
