/** Shape returned by GET /api/v1/health/ready (and nested in Nest 503 bodies). */
export type ReadinessProbe = {
  state?: string;
  required?: boolean;
  detail?: string;
};

export type ReadinessBody = {
  status?: string;
  scope?: string;
  residualRisk?: string;
  checks?: Record<string, ReadinessProbe | string>;
};

/** Nest may wrap the report in `{ statusCode, message }` when not ready. */
export function parseReadinessJson(json: unknown): ReadinessBody | null {
  if (!json || typeof json !== 'object') return null;
  const root = json as Record<string, unknown>;
  if (root.status === 'ready' || root.status === 'not_ready') {
    return root as ReadinessBody;
  }
  const message = root.message;
  if (message && typeof message === 'object') {
    return message as ReadinessBody;
  }
  return root as ReadinessBody;
}

export function formatReadinessCheck(check: ReadinessProbe | string | undefined | null): string {
  if (check == null) return '—';
  if (typeof check === 'string') return check;
  const state = check.state?.trim();
  const detail = check.detail?.trim();
  if (state && detail) return `${state} — ${detail}`;
  return state || detail || '—';
}