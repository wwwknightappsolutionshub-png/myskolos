import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { DashBoard } from '@/components/dash/DashLayout';
import { StaffProfileForm } from '../portal/staff/staff-profile-form';
import { DeletionRequestForm } from './deletion-request-form';

export const dynamic = 'force-dynamic';

const ROLE_LABELS: Record<string, string> = {
  school_admin: 'Admin',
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
      purpose="This profile is school-local. It does not unlock another school’s data even if the email matches elsewhere."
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
      <DashBoard title="Profile" subtitle="Visible only inside this school workspace">
        {staff ? (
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
        ) : (
          <dl className="ms-ov-email">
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
            <div>
              <dt>MFA</dt>
              <dd>
                <span
                  className={
                    me.mfaEnabled ? 'ms-sg-status ms-sg-status-ok' : 'ms-sg-status ms-sg-status-pending'
                  }
                >
                  {me.mfaEnabled ? 'enrolled' : 'not enrolled'}
                </span>
              </dd>
            </div>
          </dl>
        )}
        {staff ? (
          <dl className="ms-ov-email ms-account-secure">
            <div>
              <dt>Email</dt>
              <dd>{me.email}</dd>
            </div>
            <div>
              <dt>Roles</dt>
              <dd>{roleLabels}</dd>
            </div>
            <div>
              <dt>MFA</dt>
              <dd>
                <span
                  className={
                    me.mfaEnabled ? 'ms-sg-status ms-sg-status-ok' : 'ms-sg-status ms-sg-status-pending'
                  }
                >
                  {me.mfaEnabled ? 'enrolled' : 'not enrolled'}
                </span>
              </dd>
            </div>
          </dl>
        ) : null}
      </DashBoard>
      <DeletionRequestForm canRequestChild={me.roles.includes('parent')} />
    </SchoolModuleShell>
  );
}
