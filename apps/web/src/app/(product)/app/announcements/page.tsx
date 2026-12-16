import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { AnnouncementsClient } from './announcements-client';
import './announcements-board.css';

export const dynamic = 'force-dynamic';

export default async function AnnouncementsPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;

  const [listRes, classRes] = await Promise.all([
    serverApiFetch('/api/v1/announcements'),
    me.roles.includes('school_admin')
      ? serverApiFetch('/api/v1/school/classes')
      : Promise.resolve(null),
  ]);
  if (!listRes.ok) {
    return <Alert tone="error">Unable to load announcements for this school session.</Alert>;
  }
  const list = (await listRes.json()) as {
    announcements: Array<{
      id: string;
      announcementNumber: string;
      title: string;
      body: string;
      status: string;
      audienceType: string;
      className: string | null;
      publishedAt: string | null;
      urgent: boolean;
      emailFamilies: boolean;
      showOnWebsite: boolean;
    }>;
  };
  const classes =
    classRes && classRes.ok
      ? (
          (await classRes.json()) as {
            classes: Array<{ id: string; name: string }>;
          }
        ).classes
      : [];

  return (
    <SchoolModuleShell
      title="Announcements"
      purpose="One message to the school, a class, or staff. Families also see published notices in the portal."
    >
      <AnnouncementsClient
        canManage={me.roles.includes('school_admin')}
        classes={classes}
        initial={list.announcements}
      />
    </SchoolModuleShell>
  );
}
