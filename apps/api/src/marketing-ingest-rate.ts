const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_KEY = 8;
const hits = new Map<string, number[]>();

/** In-process ingest throttle (single-VPS demo). Key on hashed client network id from BFF. */
export function consumeMarketingIngestRate(ipHash: string, now = Date.now()): boolean {
  const key = ipHash.trim().slice(0, 64) || 'unknown';
  const prior = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (prior.length >= MAX_PER_KEY) {
    hits.set(key, prior);
    return false;
  }
  prior.push(now);
  hits.set(key, prior);
  return true;
}