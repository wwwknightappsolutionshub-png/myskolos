import type { Metadata } from 'next';
import { Suspense } from 'react';
import { fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { MessagesClient } from './messages-client';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Messages · MySkolOS',
  robots: { index: false, follow: false },
};

export default async function MessagesPage() {
  const me = await fetchMeServer();
  if (!me) return null;

  return (
    <SchoolModuleShell
      title="Messages"
      purpose="In-app school chat for your role. Device push and SMS are not connected yet."
    >
      <Suspense fallback={<p>Loading chats…</p>}>
        <MessagesClient roles={me.roles ?? []} accountId={me.accountId} />
      </Suspense>
    </SchoolModuleShell>
  );
}
