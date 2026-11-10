import { IdScanClient } from './id-scan-client';

export const dynamic = 'force-dynamic';

export default async function IdScanPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <IdScanClient token={decodeURIComponent(token)} />;
}
