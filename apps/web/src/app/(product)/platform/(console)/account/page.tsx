import { redirect } from 'next/navigation';
import { fetchPlatformMe, platformNeedsMfaEnrollment } from '@/lib/platform-session';
import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell, ToolCard } from '../cc-components';
import { PlatformLogoutButton } from '../logout-button';
import { LivePreferencesPanel, LiveAuditPanel } from '../cc-live-panels';

export const dynamic = 'force-dynamic';

export default async function PlatformAccountPage() {
  const me = await fetchPlatformMe();
  if (!me) redirect('/platform/login');
  if (platformNeedsMfaEnrollment(me)) redirect('/platform/security/mfa');

  const group = getPlatformMenuGroup('account')!;
  const mfa = group.tools.find((t) => t.id === 'mfa')!;
  const session = group.tools.find((t) => t.id === 'session')!;

  return (
    <PlatformModuleShell
      group={group}
      kicker="Access & people"
      title="My account"
      purpose="Your platform operator profile, authenticator, preferences, and session controls."
      actions={[
        { href: '/platform/security/mfa', label: 'Authenticator' },
        { href: '/platform/users', label: 'Platform users', primary: true },
      ]}
      stats={[
        {
          label: 'Signed in',
          value: me.email?.split('@')[0] ?? 'Operator',
          note: me.email ?? '',
          textValue: true,
        },
        {
          label: 'MFA',
          value: me.mfaEnabled ? 'On' : 'Required',
          note: 'TOTP enforced',
          textValue: true,
        },
        {
          label: 'Realm',
          value: 'Platform',
          note: 'Not school-local',
          textValue: true,
        },
      ]}
    >
      <section className="ms-desk-panel">
        <header className="ms-desk-panel-head">
          <div>
            <h2>Profile</h2>
            <p>From the verified platform session — no secrets shown</p>
          </div>
        </header>
        <dl className="ms-desk-profile-grid">
          <div className="ms-desk-metric">
            <dt>Email</dt>
            <dd>{me.email}</dd>
          </div>
          <div className="ms-desk-metric">
            <dt>Account id</dt>
            <dd>
              <code>{me.accountId}</code>
            </dd>
          </div>
          <div className="ms-desk-metric">
            <dt>MFA</dt>
            <dd>{me.mfaEnabled ? 'Enabled' : 'Not enabled'}</dd>
          </div>
        </dl>
      </section>

      <ToolCard tool={mfa}>
        <p>
          Mandatory TOTP remains enforced. Manage enrollment at{' '}
          <a href="/platform/security/mfa">Authenticator setup</a>.
        </p>
      </ToolCard>

      <ToolCard tool={session}>
        <p>Ends the current platform control-plane session only (not school sessions).</p>
        <PlatformLogoutButton />
      </ToolCard>

      <LivePreferencesPanel />
      <LiveAuditPanel actionPrefix="platform." title="My recent platform actions" />
    </PlatformModuleShell>
  );
}
