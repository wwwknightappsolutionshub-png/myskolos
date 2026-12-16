import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { UsersClient } from './users-client';
import './users-board.css';

export const dynamic = 'force-dynamic';

export default async function SchoolUsersPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  if (!me.roles.includes('school_admin')) {
    return (
      <SchoolModuleShell title="School users" purpose="School lead access is required.">
        <Alert tone="error">School School lead access is required for the account directory.</Alert>
      </SchoolModuleShell>
    );
  }

  const res = await serverApiFetch('/api/v1/school/accounts');
  if (!res.ok) {
    return <Alert tone="error">Unable to load school accounts ({res.status}).</Alert>;
  }
  const payload = (await res.json()) as {
    accounts: Array<{
      id: string;
      email: string;
      displayName: string;
      status: string;
      mfaEnabled: boolean;
      roles: string[];
      createdAt: string;
    }>;
    total: number;
  };
  const mfaOn = payload.accounts.filter((a) => a.mfaEnabled).length;

  return (
    <SchoolModuleShell
      title="School users & access"
      purpose="Accounts exist only inside this school’s database. The same email may exist independently in another school and never shares a session."
      actions={[
        { href: '/app/staff', label: 'Invite staff' },
        { href: '/app/security/mfa', label: 'Authenticator', primary: true },
      ]}
      stats={[
        { label: 'Accounts', value: String(payload.total) },
        { label: 'MFA enabled', value: String(mfaOn) },
      ]}
      destinations={[
        { href: '/app/staff', label: 'Staff', detail: 'Invite and HR records' },
        { href: '/app/account', label: 'My account', detail: 'Your security' },
        { href: '/app/security/mfa', label: 'MFA', detail: 'Authenticator' },
      ]}
    >
      <UsersClient accounts={payload.accounts} />
    </SchoolModuleShell>
  );
}
