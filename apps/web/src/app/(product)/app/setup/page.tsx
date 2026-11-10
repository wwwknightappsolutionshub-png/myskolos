import { Suspense } from 'react';
import { Alert } from '@myskolos/ui';
import { serverApiFetch, fetchMeServer } from '@/lib/server-api';
import { SchoolModuleShell } from '@/components/dash/SchoolDash';
import { SetupClient } from './setup-client';

export const dynamic = 'force-dynamic';

type SetupPayload = {
  tenantId: string;
  profile: {
    displayName: string;
    legalName: string | null;
    schoolCode: string | null;
    phone: string | null;
    email: string | null;
    addressLine1: string | null;
    city: string | null;
    stateRegion: string | null;
    countryCode: string;
  } | null;
  checklist: Array<{
    code: string;
    title: string;
    status: 'complete' | 'incomplete' | 'deferred';
    requiredForPilot: boolean;
    detail: string;
    urgency: 'green' | 'orange' | 'red';
    urgencyLabel: string;
    daysOpen: number;
  }>;
  setupComplete: boolean;
};

export default async function SetupPage() {
  const me = await fetchMeServer();
  if (!me) {
    return <Alert tone="error">Session required.</Alert>;
  }

  const res = await serverApiFetch('/api/v1/school/setup');
  if (!res.ok) {
    return (
      <Alert tone="error">
        Unable to load school setup ({res.status}). Confirm the API is reachable and your session is
        valid for this host.
      </Alert>
    );
  }
  const data = (await res.json()) as SetupPayload;
  if (data.tenantId !== me.tenantId) {
    return <Alert tone="error">Tenant mismatch — access denied.</Alert>;
  }

  return (
    <SchoolModuleShell
      kicker="School onboarding"
      title="School setup"
      purpose="Guided steps for profile, campuses and academic year. Status always comes from saved school data — not a fake progress bar."
    >
      <Suspense fallback={<p className="ms-ov-quiet">Loading setup wizard…</p>}>
        <SetupClient
          canEdit={me.roles.includes('school_admin')}
          initialProfile={data.profile}
          initialChecklist={data.checklist}
        />
      </Suspense>
    </SchoolModuleShell>
  );
}
