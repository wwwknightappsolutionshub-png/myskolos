import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { StaffProfileForm } from '../portal/staff/staff-profile-form';
import { AccountSignInFacts } from './account-sign-in-facts';
import { DeletionRequestForm } from './deletion-request-form';
import { ChangePasswordForm } from './change-password-form';

export const dynamic = 'force-dynamic';

const ROLE_LABELS: Record<string, string> = {
  school_admin: 'School lead',
  teacher: 'Teacher',
  bursar: 'Bursar',
  accounts: 'Accounts',
  parent: 'Parent',
  student: 'Student',
  health_officer: 'Health officer',
  librarian: 'Librarian',
  house_master: 'House master',
  storekeeper: 'Storekeeper',
  driver: 'Driver',
  bus_coordinator: 'Bus coordinator',
};

export default async function SchoolAccountPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const roleLabels = me.roles.map((r) => ROLE_LABELS[r] ?? r).join(', ') || 'none';
  const staffRes = await serverApiFetch('/api/v1/portal/staff');
  const staffPayload = staffRes.ok
    ? ((await staffRes.json()) as {
        staff: {
          staffNumber: string;
          givenName: string;
          familyName: string;
          jobTitle: string | null;
          department: string | null;
          employmentStatus: string;
          startedOn: string | null;
          phoneWhatsapp: string | null;
          addressLine: string | null;
          accountEmail: string | null;
        } | null;
      })
    : { staff: null };
  const staff = staffPayload.staff;

  return (
    <SchoolModuleShell
      title="My account & security"
      purpose="This profile is school-local. It does not unlock another school's data even if the email matches elsewhere."
      actions={[{ href: '/app/security/mfa', label: 'Manage authenticator', primary: true }]}
      stats={[
        {
          label: 'MFA',
          value: me.mfaEnabled ? 'On' : 'Off',
          note: me.mfaEnabled ? 'Authenticator enrolled' : 'Not enrolled yet',
          textValue: true,
        },
        {
          label: 'Roles',
          value: roleLabels,
          textValue: true,
        },
      ]}
      destinations={[
        { href: '/app/security/mfa', label: 'Authenticator', detail: 'TOTP setup' },
        ...(me.roles.includes('school_admin')
          ? [{ href: '/app/users', label: 'School users', detail: 'Account directory' }]
          : []),
        (me.roles.includes('parent') || me.roles.includes('student')) &&
        !me.roles.includes('school_admin') &&
        !me.roles.includes('teacher')
          ? { href: '/app/portal', label: 'Dashboard', detail: 'Family board' }
          : { href: '/app', label: 'Home', detail: 'Role overview' },
      ]}
    >
      <div className="ms-mod ms-led ms-account" data-hydrated="true">
        <section className="ms-paysetup-block" aria-labelledby="acct-profile-heading">
          <header className="ms-paysetup-block-head">
            <h2 id="acct-profile-heading" className="ms-paysetup-block-title">
              Profile
            </h2>
            <p className="ms-paysetup-block-lead">
              {staff
                ? 'Staff directory fields you may update yourself. Employment status and pay stay with school admin.'
                : 'Identity for this school workspace. Editable staff directory fields appear when your login is linked to a staff record.'}
            </p>
          </header>
          <div className="ms-coa-layout ms-account-layout">
            {staff ? (
              <div className="ms-led-dock ms-account-panel">
                <header className="ms-led-dock-head">
                  <div>
                    <h3>Directory details</h3>
                    <p className="ms-led-meta">Visible only inside this school.</p>
                  </div>
                </header>
                <div className="ms-led-dock-form ms-account-profile">
                  <StaffProfileForm
                    staff={{
                    givenName: staff.givenName,
                    familyName: staff.familyName,
                    jobTitle: staff.jobTitle,
                    department: staff.department,
                    startedOn: staff.startedOn,
                    phoneWhatsapp: staff.phoneWhatsapp,
                    addressLine: staff.addressLine,
                    staffNumber: staff.staffNumber,
                    employmentStatus: staff.employmentStatus,
                    accountEmail: staff.accountEmail || me.email || null,
                    }}
                  />
                </div>
              </div>
            ) : (
              <section className="ms-led-dock ms-account-panel" aria-labelledby="acct-identity-title">
                <header className="ms-led-dock-head">
                  <div>
                    <h3 id="acct-identity-title">Your identity</h3>
                    <p className="ms-led-meta">Managed by school administrators for directory-linked staff.</p>
                  </div>
                </header>
                <dl className="ms-account-dl">
                  <div>
                    <dt>Name</dt>
                    <dd>{me.displayName}</dd>
                  </div>
                  <div>
                    <dt>Email</dt>
                    <dd>{me.email}</dd>
                  </div>
                  <div>
                    <dt>Roles</dt>
                    <dd>{roleLabels}</dd>
                  </div>
                </dl>
              </section>
            )}

            <aside className="ms-led-board ms-account-panel" aria-labelledby="acct-access-title">
              <header className="ms-led-board-head">
                <div>
                  <h3 id="acct-access-title">Sign-in &amp; access</h3>
                  <p className="ms-led-meta">How you authenticate at this school.</p>
                </div>
              </header>
              <AccountSignInFacts
                email={me.email}
                roleLabels={roleLabels}
                mfaEnabled={Boolean(me.mfaEnabled)}
              />
            </aside>
          </div>
        </section>

        <section className="ms-paysetup-block" aria-labelledby="acct-security-heading">
          <header className="ms-paysetup-block-head">
            <h2 id="acct-security-heading" className="ms-paysetup-block-title">
              Security
            </h2>
            <p className="ms-paysetup-block-lead">
              Password changes apply to this school only and end every active session on save.
            </p>
          </header>
          <div className="ms-coa-layout ms-account-layout">
            <ChangePasswordForm />
            <aside className="ms-led-board ms-account-panel" aria-labelledby="acct-pwd-notes-title">
              <header className="ms-led-board-head">
                <div>
                  <h3 id="acct-pwd-notes-title">After you save</h3>
                  <p className="ms-led-meta">What happens next.</p>
                </div>
              </header>
              <ul className="ms-account-notes">
                <li>You are returned to sign in with your new password.</li>
                <li>Phones, tablets, and browsers signed in here are logged out together.</li>
                <li>
                  Use <strong>Manage authenticator</strong> in the page header for MFA — not the password
                  form.
                </li>
              </ul>
            </aside>
          </div>
        </section>

        <section className="ms-paysetup-block" aria-labelledby="acct-data-heading">
          <header className="ms-paysetup-block-head">
            <h2 id="acct-data-heading" className="ms-paysetup-block-title">
              Data &amp; privacy requests
            </h2>
            <p className="ms-paysetup-block-lead">
              Ask the school to review deletion or correction. Administrators decide what happens next.
            </p>
          </header>
          <DeletionRequestForm canRequestChild={me.roles.includes('parent')} />
        </section>
      </div>
    </SchoolModuleShell>
  );
}