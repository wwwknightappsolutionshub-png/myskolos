import { ForbiddenException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { buildAttachmentDisposition } from './content-disposition.js';

/** Reject HTTP Range so partial responses cannot bypass full auth/integrity checks. */
export function rejectRangeRequests(req: Request): void {
  const range = req.headers.range;
  if (range !== undefined && String(range).trim() !== '') {
    throw new ForbiddenException({
      code: 'DOC_RANGE_UNSUPPORTED',
      message: 'Range requests are not supported for private downloads',
    });
  }
}

export function applyPrivateDownloadHeaders(
  res: Response,
  input: { contentType: string; filename: string },
): void {
  res.setHeader('Content-Type', input.contentType);
  res.setHeader('Content-Disposition', buildAttachmentDisposition(input.filename));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Frame-Options', 'DENY');
  // Prefer attachment downloads; discourage inline rendering of untrusted bytes.
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
}

/**
 * In-process upload rate limiter (engineering default).
 * OD-25 remains OPEN — not a binding product quota.
 * Keyed by tenantId:accountId. Not durable across process restarts.
 * Not shared across API worker/process replicas — each process has its own Map;
 * effective limit scales with replica count. Cross-worker enforcement needs an
 * owner-approved shared store (e.g. Redis already in local Compose) — see docs/32.
 */
const uploadBuckets = new Map<string, { count: number; windowStartMs: number }>();

export function resolveUploadRatePerHour(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.FILE_UPLOAD_RATE_PER_HOUR;
  if (!raw) return 60;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 60;
}

export function assertUploadRateAllowed(
  tenantId: string,
  accountId: string,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const limit = resolveUploadRatePerHour(env);
  const key = `${tenantId}:${accountId}`;
  const now = Date.now();
  const windowMs = 60 * 60 * 1000;
  const current = uploadBuckets.get(key);
  if (!current || now - current.windowStartMs >= windowMs) {
    uploadBuckets.set(key, { count: 1, windowStartMs: now });
    return;
  }
  if (current.count >= limit) {
    throw new ForbiddenException({
      code: 'UPLOAD_RATE_LIMITED',
      message: 'Upload rate limit exceeded',
    });
  }
  current.count += 1;
}

/** Test helper — clear rate buckets between cases. */
export function resetUploadRateLimitForTests(): void {
  uploadBuckets.clear();
}

/**
 * Public Result Checker PIN attempts (engineering default).
 * Keyed by tenantHost:clientIp. In-process only — same caveats as upload limiter.
 */
const pinCheckBuckets = new Map<string, { count: number; windowStartMs: number }>();

export function resolvePinCheckRatePerMinute(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.RESULT_PIN_CHECK_RATE_PER_MINUTE;
  if (!raw) return 12;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 12;
}

export function assertPinCheckRateAllowed(
  tenantHost: string,
  clientIp: string,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const limit = resolvePinCheckRatePerMinute(env);
  const key = `${tenantHost}:${clientIp || 'unknown'}`;
  const now = Date.now();
  const windowMs = 60 * 1000;
  const current = pinCheckBuckets.get(key);
  if (!current || now - current.windowStartMs >= windowMs) {
    pinCheckBuckets.set(key, { count: 1, windowStartMs: now });
    return;
  }
  if (current.count >= limit) {
    throw new ForbiddenException({
      code: 'PIN_CHECK_RATE_LIMITED',
      message: 'Too many result checks. Try again shortly.',
    });
  }
  current.count += 1;
}

export function resetPinCheckRateLimitForTests(): void {
  pinCheckBuckets.clear();
}
