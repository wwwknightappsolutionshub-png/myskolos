import { Alert } from '@myskolos/ui';
import { loadControlCentre } from '../control-data';
import { serverApiFetch } from '@/lib/server-api';
import { WebsiteClient } from './website-client';

export const dynamic = 'force-dynamic';

export default async function SchoolWebsiteSettingsPage() {
  const loaded = await loadControlCentre();
  if (!loaded.ok) return loaded.node;
  const res = await serverApiFetch('/api/v1/websites');
  if (!res.ok) {
    return (
      <Alert tone="error">
        {res.status === 403
          ? 'Only the school administrator can manage this school’s public website.'
          : `Unable to load the school website (${res.status}).`}
      </Alert>
    );
  }
  const data = (await res.json()) as {
    pages: Array<{
      id: string;
      slug: string;
      title: string;
      draftBody: string;
      publishedBody: string | null;
      status: string;
      coverDocumentId: string | null;
    }>;
    seo: { siteTitle: string; siteDescription: string; robotsIndex: boolean };
    events: Array<{ action: string; at: string | null; actor: string }>;
  };
  return <WebsiteClient initial={data} />;
}
