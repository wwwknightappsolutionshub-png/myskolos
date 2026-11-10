import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { AnnouncementDetailClient } from './announcement-detail-client';

export const dynamic = 'force-dynamic';

export default async function AnnouncementDetailPage({
  params,
}: {
  params: Promise<{ announcementId: string }>;
}) {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  const { announcementId } = await params;
  const res = await serverApiFetch(`/api/v1/announcements/${announcementId}`);
  if (!res.ok) {
    return (
      <SchoolModuleShell title="Announcements" purpose="This notice is not visible to this account.">
        <Alert tone="error">Announcement was not found or is not visible to this account.</Alert>
      </SchoolModuleShell>
    );
  }
  const payload = (await res.json()) as {
    announcement: {
      id: string;
      announcementNumber: string;
      title: string;
      body: string;
      status: string;
      audienceType: string;
      className: string | null;
      publishedAt: string | null;
      archivedAt: string | null;
      expiresAt: string | null;
    };
  };

  return (
    <SchoolModuleShell
      title={payload.announcement.title}
      purpose={`${payload.announcement.announcementNumber} · ${payload.announcement.status}`}
      actions={[{ href: '/app/announcements', label: 'Back to announcements' }]}
    >
      <AnnouncementDetailClient
        canManage={me.roles.includes('school_admin')}
        initial={payload.announcement}
      />
    </SchoolModuleShell>
  );
}
