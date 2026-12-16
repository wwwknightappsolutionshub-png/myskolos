const SENSITIVE_META_KEY = /secret|token|password|hash|cookie|authorization|sealed|key/i;

/** True when a public-config or audit value looks like a credential rather than a label. */
export function looksLikeCredential(value: string): boolean {
  const s = value.trim();
  if (!s) return false;
  if (/bearer\s+\S+/i.test(s)) return true;
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(s)) return true;
  if (/^(postgres|mysql|mongodb|redis):\/\//i.test(s)) return true;
  if (/\b(secret|password|api[_-]?key|private[_-]?key)\b\s*[:=]/i.test(s)) return true;
  if (/^eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/.test(s)) return true;
  return false;
}

/**
 * Copy audit meta for an operator screen.
 * Sensitive field names and credential-shaped strings are replaced.
 * Arrays are walked. The exact field name `key` can be kept for config-key history.
 */
export function sanitizeAuditMeta(raw: unknown, opts: { keepConfigKey?: boolean } = {}): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (SENSITIVE_META_KEY.test(k) && !(opts.keepConfigKey && k === 'key')) {
      out[k] = '[redacted]';
      continue;
    }
    out[k] = sanitizeAuditValue(v, opts);
  }
  return out;
}

function sanitizeAuditValue(value: unknown, opts: { keepConfigKey?: boolean }): unknown {
  if (typeof value === 'string') {
    return looksLikeCredential(value) ? '[redacted]' : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeAuditValue(item, opts));
  }
  if (value && typeof value === 'object') {
    return sanitizeAuditMeta(value, opts);
  }
  return value;
}
