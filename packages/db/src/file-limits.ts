/**
 * Engineering defaults for DOC-01 / IMP-01. OD-25 / OD-41 remain OPEN —
 * these are not owner-approved product limits; keep them configurable via env.
 */
export const DOC_ALLOWED_EXTENSIONS = ['.pdf', '.jpg', '.jpeg', '.png'] as const;
export const DOC_ALLOWED_MIMES = ['application/pdf', 'image/jpeg', 'image/png'] as const;

export const IMPORT_ALLOWED_EXTENSIONS = ['.csv', '.xlsx'] as const;
export const IMPORT_ALLOWED_MIMES = [
  'text/csv',
  'application/csv',
  'text/plain',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/zip',
] as const;

/** Default 5 MiB — OD-25 candidate, not binding product policy. */
export const DEFAULT_DOC_MAX_BYTES = 5 * 1024 * 1024;
/** Default 5 MiB — OD-25 candidate. */
export const DEFAULT_IMPORT_MAX_BYTES = 5 * 1024 * 1024;
/** Default 10_000 rows — OD-25 candidate. */
export const DEFAULT_IMPORT_MAX_ROWS = 10_000;

export const MAX_ORIGINAL_FILENAME_LENGTH = 180;

export function resolveDocMaxBytes(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.DOC_MAX_BYTES;
  if (!raw) return DEFAULT_DOC_MAX_BYTES;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_DOC_MAX_BYTES;
}

export function resolveImportMaxBytes(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.IMPORT_MAX_BYTES;
  if (!raw) return DEFAULT_IMPORT_MAX_BYTES;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_IMPORT_MAX_BYTES;
}

export function resolveImportMaxRows(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.IMPORT_MAX_ROWS;
  if (!raw) return DEFAULT_IMPORT_MAX_ROWS;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_IMPORT_MAX_ROWS;
}
