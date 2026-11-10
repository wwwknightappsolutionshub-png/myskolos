import { StaffIdScanClient } from './sid-scan-client';

export const dynamic = 'force-dynamic';

export default async function StaffIdScanPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <StaffIdScanClient token={decodeURIComponent(token)} />;
}
