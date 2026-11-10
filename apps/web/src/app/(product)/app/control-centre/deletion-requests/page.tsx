import { Alert } from '@myskolos/ui';
import { fetchMeServer, serverApiFetch } from '@/lib/server-api';
import { CtrlPage } from '../ctrl-kit';
import { DeletionRequestsClient } from './deletion-requests-client';

export const dynamic = 'force-dynamic';

export default async function DeletionRequestsPage() {
  const me = await fetchMeServer();
  if (!me) return <Alert tone="error">Session required.</Alert>;
  if (!me.roles.includes('school_admin')) {
    return <Alert tone="error">school_admin is required to open Control Centre.</Alert>;
  }
  const res = await serverApiFetch('/api/v1/school/control-centre/deletion-requests');
  if (!res.ok) {
    return <Alert tone="error">Unable to load deletion requests ({res.status}).</Alert>;
  }
  const payload = (await res.json()) as {
    requests: Array<{
      id: string;
      requesterAccountId: string;
      requestKind: string;
      subjectNote: string;
      status: string;
      createdAt: string;
    }>;
  };

  return (
    <CtrlPage
      title="Account deletion requests"
      detail="This is a review inbox only. MySkolOS does not automatically erase a login, a pupil record, or a whole school when someone asks to be deleted. What a request covers is still an open owner decision (OD-33)."
    >
      <DeletionRequestsClient initial={payload.requests} />
    </CtrlPage>
  );
}
