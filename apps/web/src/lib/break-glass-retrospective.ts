/**
 * Client-side helpers for break-glass retrospective review UI.
 * Authoritative rules remain in packages/db recordBreakGlassRetrospectiveReview.
 */

export function validateRetrospectiveNotes(notes: string): {
  ok: boolean;
  message?: string;
} {
  const trimmed = String(notes ?? '').trim();
  if (trimmed.length < 3) {
    return { ok: false, message: 'Review notes must be at least 3 characters.' };
  }
  if (trimmed.length > 2000) {
    return { ok: false, message: 'Review notes must be at most 2000 characters.' };
  }
  return { ok: true };
}

/** UI hint only — backend GRANT_SELF_REVIEW is authoritative. */
export function isSelfRetrospectiveReview(
  currentAccountId: string,
  requesterId: string,
): boolean {
  if (!currentAccountId || !requesterId) return false;
  return currentAccountId === requesterId;
}

export function retrospectiveSubmitErrorMessage(
  status: number,
  body: { code?: string; message?: string } | null,
): string {
  const code = body?.code;
  if (status === 401 || code === 'PLATFORM_AUTH_REQUIRED') {
    return 'Platform sign-in required.';
  }
  if (code === 'GRANT_SELF_REVIEW') {
    return 'Independent review required — you cannot review your own break-glass grant.';
  }
  if (code === 'GRANT_ALREADY_REVIEWED') {
    return 'This break-glass grant already has a retrospective review.';
  }
  if (code === 'GRANT_NOT_FOUND') {
    return 'Grant not found.';
  }
  if (status === 400 || code === 'GRANT_INVALID') {
    return body?.message || 'Review notes are invalid (3–2000 characters).';
  }
  if (status === 403) {
    return body?.message || 'Not allowed to submit this review.';
  }
  return 'Could not record retrospective review.';
}
