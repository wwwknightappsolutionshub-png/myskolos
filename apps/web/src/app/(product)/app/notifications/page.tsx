import type { Metadata } from 'next';
import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { NotificationsClient } from './notifications-client';
import './notifications-board.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Notifications · MySkolOS',
  robots: { index: false, follow: false },
};

export default async function NotificationsPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;

  let classes: Array<{ id: string; name: string }> = [];
  const classRes = await serverApiFetch('/api/v1/school/classes');
  if (classRes.ok) {
    const data = (await classRes.json()) as {
      classes?: Array<{ id: string; name?: string; displayName?: string }>;
    };
    classes = (data.classes ?? []).map((c) => ({
      id: c.id,
      name: c.name || c.displayName || c.id,
    }));
  }

  return (
    <SchoolModuleShell
      title="Notifications"
      purpose="In-app alerts for this school account. Platform broadcasts and school broadcasts land here. Device push waits on a vendor (OD-09)."
      destinations={[
        { href: '/app/announcements', label: 'Announcements', detail: 'Published notices' },
        { href: '/app/messages', label: 'Messages', detail: 'Direct threads' },
      ]}
    >
      <NotificationsClient roles={me.roles ?? []} classes={classes} />
    </SchoolModuleShell>
  );
}
