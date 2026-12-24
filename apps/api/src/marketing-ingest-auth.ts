import { timingSafeEqual } from 'node:crypto';

export const MARKETING_INGEST_HEADER = 'x-myskolos-marketing-ingest';

export function resolveMarketingContactIngestSecret(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const raw = env.MARKETING_CONTACT_INGEST_SECRET?.trim();
  if (!raw || raw.length < 32) return null;
  return raw;
}

export function marketingIngestSecretMatches(
  headerValue: string | undefined,
  expected: string,
): boolean {
  const raw = headerValue?.trim() ?? '';
  if (!raw) return false;
  const a = Buffer.from(raw);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}