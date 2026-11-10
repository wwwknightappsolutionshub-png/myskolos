import { createHash } from 'node:crypto';
import { TenantAccessError } from './errors.js';
import {
  DOC_ALLOWED_EXTENSIONS,
  DOC_ALLOWED_MIMES,
  IMPORT_ALLOWED_EXTENSIONS,
  IMPORT_ALLOWED_MIMES,
  MAX_ORIGINAL_FILENAME_LENGTH,
} from './file-limits.js';
import { looksLikeZip } from './xlsx-workbook.js';

export type DetectedKind = 'pdf' | 'jpeg' | 'png' | 'csv' | 'xlsx';

export interface ValidatedUpload {
  kind: DetectedKind;
  detectedMime: string;
  extension: string;
  safeOriginalFilename: string;
  checksumSha256: string;
  byteSize: number;
}

function stripUnsafeFilenameChars(value: string): string {
  let out = '';
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    if (code < 32 || code === 127) continue;
    if ('<>:"|?*'.includes(ch)) {
      out += '_';
      continue;
    }
    out += ch;
  }
  return out.trim();
}

function normalizeFilename(raw: string): string {
  const base = raw.replace(/\\/g, '/').split('/').pop() ?? '';
  const cleaned = stripUnsafeFilenameChars(base);
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    throw new TenantAccessError('FILE_NAME_INVALID', 'Filename is required');
  }
  if (cleaned.length > MAX_ORIGINAL_FILENAME_LENGTH) {
    throw new TenantAccessError('FILE_NAME_INVALID', 'Filename too long');
  }
  return cleaned;
}

function extensionOf(filename: string): string {
  const i = filename.lastIndexOf('.');
  if (i < 0) return '';
  return filename.slice(i).toLowerCase();
}

export function detectContentKind(bytes: Buffer): DetectedKind | null {
  if (looksLikeZip(bytes)) return 'xlsx';
  if (bytes.length >= 5 && bytes.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'pdf';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png';
  }
  // CSV: reject null bytes / high binary; require printable-ish UTF-8
  if (bytes.includes(0)) return null;
  const sample = bytes.subarray(0, Math.min(bytes.length, 4096)).toString('utf8');
  if (!sample.trim()) return null;
  for (const ch of sample) {
    const code = ch.charCodeAt(0);
    // Allow TAB/LF/CR; reject other C0 controls.
    if (code < 32 && code !== 9 && code !== 10 && code !== 13) return null;
  }
  // Must look like delimited text (header-ish comma or newline)
  if (!/[,;\t\n\r]/.test(sample)) return null;
  return 'csv';
}

function mimeFor(kind: DetectedKind): string {
  switch (kind) {
    case 'pdf':
      return 'application/pdf';
    case 'jpeg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'csv':
      return 'text/csv';
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
}

function extensionsFor(kind: DetectedKind): readonly string[] {
  switch (kind) {
    case 'pdf':
      return ['.pdf'];
    case 'jpeg':
      return ['.jpg', '.jpeg'];
    case 'png':
      return ['.png'];
    case 'csv':
      return ['.csv'];
    case 'xlsx':
      return ['.xlsx'];
  }
}

/**
 * Never trust browser MIME or client path. Extension, declared MIME and magic
 * bytes must agree for document uploads; CSV uses text heuristics + extension.
 */
export function validateDocumentUpload(input: {
  originalFilename: string;
  declaredMime: string | undefined;
  bytes: Buffer;
  maxBytes: number;
}): ValidatedUpload {
  if (!input.bytes.length) {
    throw new TenantAccessError('FILE_EMPTY', 'Empty upload rejected');
  }
  if (input.bytes.length > input.maxBytes) {
    throw new TenantAccessError('FILE_TOO_LARGE', 'Upload exceeds size limit');
  }
  const safeOriginalFilename = normalizeFilename(input.originalFilename);
  const extension = extensionOf(safeOriginalFilename);
  if (!(DOC_ALLOWED_EXTENSIONS as readonly string[]).includes(extension)) {
    throw new TenantAccessError('FILE_TYPE_REJECTED', 'File type not allowed');
  }
  const kind = detectContentKind(input.bytes);
  if (!kind || kind === 'csv' || kind === 'xlsx') {
    throw new TenantAccessError(
      'FILE_SIGNATURE_REJECTED',
      'Content does not match an allowed type',
    );
  }
  if (!extensionsFor(kind).includes(extension)) {
    throw new TenantAccessError('FILE_EXTENSION_MISMATCH', 'Extension does not match content');
  }
  const detectedMime = mimeFor(kind);
  const declared = (input.declaredMime ?? '').split(';')[0]!.trim().toLowerCase();
  if (
    declared &&
    !(DOC_ALLOWED_MIMES as readonly string[]).includes(declared) &&
    declared !== 'application/octet-stream'
  ) {
    throw new TenantAccessError('FILE_MIME_REJECTED', 'Declared MIME type not allowed');
  }
  if (
    declared &&
    declared !== 'application/octet-stream' &&
    declared !== detectedMime &&
    !(kind === 'jpeg' && declared === 'image/jpg')
  ) {
    throw new TenantAccessError('FILE_MIME_MISMATCH', 'Declared MIME does not match content');
  }
  return {
    kind,
    detectedMime,
    extension,
    safeOriginalFilename,
    checksumSha256: createHash('sha256').update(input.bytes).digest('hex'),
    byteSize: input.bytes.length,
  };
}

export function validateImportUpload(input: {
  originalFilename: string;
  declaredMime: string | undefined;
  bytes: Buffer;
  maxBytes: number;
}): ValidatedUpload {
  if (!input.bytes.length) {
    throw new TenantAccessError('FILE_EMPTY', 'Empty upload rejected');
  }
  if (input.bytes.length > input.maxBytes) {
    throw new TenantAccessError('FILE_TOO_LARGE', 'Upload exceeds size limit');
  }
  const safeOriginalFilename = normalizeFilename(input.originalFilename);
  const extension = extensionOf(safeOriginalFilename);
  if (extension === '.xls' || extension === '.ods' || extension === '.xlsm') {
    throw new TenantAccessError(
      'IMPORT_XLSX_DEFERRED',
      'Only CSV and XLSX are accepted — XLS, XLSM and ODS remain closed',
    );
  }
  if (!(IMPORT_ALLOWED_EXTENSIONS as readonly string[]).includes(extension)) {
    throw new TenantAccessError('FILE_TYPE_REJECTED', 'Only CSV and XLSX imports are supported');
  }
  const kind = detectContentKind(input.bytes);
  if (extension === '.xlsx') {
    if (kind !== 'xlsx') {
      throw new TenantAccessError('FILE_SIGNATURE_REJECTED', 'Content is not a valid XLSX workbook');
    }
  } else if (kind !== 'csv') {
    throw new TenantAccessError('FILE_SIGNATURE_REJECTED', 'Content is not a valid CSV text file');
  }
  const declared = (input.declaredMime ?? '').split(';')[0]!.trim().toLowerCase();
  if (
    declared &&
    !(IMPORT_ALLOWED_MIMES as readonly string[]).includes(declared) &&
    declared !== 'application/octet-stream'
  ) {
    throw new TenantAccessError('FILE_MIME_REJECTED', 'Declared MIME type not allowed for import');
  }
  return {
    kind: kind === 'xlsx' ? 'xlsx' : 'csv',
    detectedMime: mimeFor(kind === 'xlsx' ? 'xlsx' : 'csv'),
    extension,
    safeOriginalFilename,
    checksumSha256: createHash('sha256').update(input.bytes).digest('hex'),
    byteSize: input.bytes.length,
  };
}

/**
 * Neutralize spreadsheet formula injection in exportable cells.
 * Prefix when the first non-whitespace character is a formula trigger, including
 * leading tab/CR/space variants used to bypass naive checks.
 */
export function escapeCsvCell(value: string): string {
  let v = value.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  // Strip BOM / NUL that can confuse spreadsheet parsers.
  v = v
    .replace(/^\uFEFF/, '')
    .split('\0')
    .join('');
  const firstSignificant = v.match(/[^\t\n ]/);
  if (firstSignificant && /[=+\-@|]/.test(firstSignificant[0]!)) {
    v = `'${v}`;
  } else if (/^[=+\-@\t|]/.test(v)) {
    v = `'${v}`;
  }
  if (/[",\n]/.test(v)) {
    return `"${v.replace(/"/g, '""')}"`;
  }
  return v;
}
