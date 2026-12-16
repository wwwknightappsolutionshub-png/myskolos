import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';
import {
  createStudentDirectInTransaction,
  linkGuardian,
  upsertGuardian,
  type StudentDirectCreateInput,
} from './admissions.js';
import { createStaffProfile } from './staff.js';
import { withdrawStudent } from './student-lifecycle.js';
import { resolveImportMaxBytes, resolveImportMaxRows } from './file-limits.js';
import { escapeCsvCell, validateImportUpload } from './file-validation.js';
import { parseXlsxImportTable, XLSX_MIME, type ImportTable } from './xlsx-workbook.js';
import { getFileScanner, scanAuthorizesAcceptance } from './file-scan.js';
import { getPrivateObjectStore } from './file-storage.js';

export type ImportJobStatus =
  | 'received'
  | 'validating'
  | 'mapping_required'
  | 'validated'
  | 'preview_ready'
  | 'committing'
  | 'committed'
  | 'rejected'
  | 'failed'
  | 'reversed';

export type ImportEntityType = 'students' | 'guardians' | 'teachers';

export type ImportRowStatus = 'valid' | 'invalid' | 'created' | 'skipped' | 'failed' | 'reversed';

export interface ImportJob {
  id: string;
  importNumber: string;
  entityType: ImportEntityType;
  status: ImportJobStatus;
  originalFilename: string;
  detectedMime: string;
  byteSize: number;
  checksumSha256: string;
  rowCount: number;
  validCount: number;
  invalidCount: number;
  createdCount: number;
  skippedCount: number;
  failedCount: number;
  errorSummary: string | null;
  createdAt: string;
  validatedAt: string | null;
  committedAt: string | null;
  canCommit: boolean;
  detectedHeaders: string[];
  columnMapping: Record<string, string> | null;
  mappableFields: Array<{ key: string; required: boolean }>;
  needsMapping: boolean;
}

export interface ImportJobRow {
  id: string;
  rowNumber: number;
  rowStatus: ImportRowStatus;
  errorCode: string | null;
  errorMessage: string | null;
  plannedAction: string | null;
  previewGivenName: string | null;
  previewFamilyName: string | null;
  previewDateOfBirth: string | null;
  previewYearName: string | null;
  previewClassCode: string | null;
  resultStudentId: string | null;
}

export const STUDENT_IMPORT_REQUIRED_HEADERS = [
  'given_name',
  'family_name',
  'date_of_birth',
  'academic_year_name',
  'class_name',
  'guardian_given_name',
  'guardian_family_name',
  'guardian_relationship',
] as const;

export const STUDENT_IMPORT_OPTIONAL_HEADERS = [
  'preferred_name',
  'guardian_email',
  'guardian_phone',
] as const;

const REQUIRED_HEADERS = STUDENT_IMPORT_REQUIRED_HEADERS;
const OPTIONAL_HEADERS = STUDENT_IMPORT_OPTIONAL_HEADERS;

export const GUARDIAN_IMPORT_REQUIRED = ['given_name', 'family_name'] as const;
export const GUARDIAN_IMPORT_OPTIONAL = [
  'email',
  'phone',
  'student_admission_number',
  'relationship',
] as const;

export const TEACHER_IMPORT_REQUIRED = ['given_name', 'family_name'] as const;
export const TEACHER_IMPORT_OPTIONAL = ['job_title', 'department', 'phone_whatsapp'] as const;

const FIELD_ALIASES: Record<string, string[]> = {
  given_name: ['given_name', 'first_name', 'firstname', 'givenname'],
  family_name: ['family_name', 'last_name', 'surname', 'lastname'],
  date_of_birth: ['date_of_birth', 'dob', 'birth_date', 'dateofbirth'],
  academic_year_name: ['academic_year_name', 'academic_year', 'year', 'session'],
  class_name: ['class_name', 'class', 'form'],
  guardian_given_name: ['guardian_given_name', 'parent_first_name', 'guardian_first_name'],
  guardian_family_name: ['guardian_family_name', 'parent_last_name', 'guardian_last_name'],
  guardian_relationship: ['guardian_relationship', 'relationship'],
  preferred_name: ['preferred_name', 'nickname'],
  guardian_email: ['guardian_email', 'parent_email'],
  guardian_phone: ['guardian_phone', 'parent_phone'],
  email: ['email', 'e_mail'],
  phone: ['phone', 'mobile', 'telephone'],
  student_admission_number: ['student_admission_number', 'admission_number', 'admission_no'],
  relationship: ['relationship', 'guardian_relationship'],
  job_title: ['job_title', 'title', 'role'],
  department: ['department', 'dept'],
  phone_whatsapp: ['phone_whatsapp', 'whatsapp', 'phone'],
};

export function normalizeImportHeader(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

export function mappableFieldsFor(entity: ImportEntityType): Array<{ key: string; required: boolean }> {
  if (entity === 'guardians') {
    return [
      ...GUARDIAN_IMPORT_REQUIRED.map((key) => ({ key, required: true })),
      ...GUARDIAN_IMPORT_OPTIONAL.map((key) => ({ key, required: false })),
    ];
  }
  if (entity === 'teachers') {
    return [
      ...TEACHER_IMPORT_REQUIRED.map((key) => ({ key, required: true })),
      ...TEACHER_IMPORT_OPTIONAL.map((key) => ({ key, required: false })),
    ];
  }
  return [
    ...REQUIRED_HEADERS.map((key) => ({ key, required: true })),
    ...OPTIONAL_HEADERS.map((key) => ({ key, required: false })),
  ];
}

export function autoMapImportHeaders(
  headers: string[],
  entity: ImportEntityType,
): Record<string, string> {
  const mapping: Record<string, string> = {};
  const used = new Set<string>();
  for (const field of mappableFieldsFor(entity)) {
    const aliases = FIELD_ALIASES[field.key] ?? [field.key];
    const hit = headers.find((h) => {
      const n = normalizeImportHeader(h);
      return aliases.includes(n) && !used.has(h);
    });
    if (hit) {
      mapping[field.key] = hit;
      used.add(hit);
    }
  }
  return mapping;
}

export function mappingCoversRequired(
  mapping: Record<string, string>,
  entity: ImportEntityType,
): boolean {
  return mappableFieldsFor(entity)
    .filter((f) => f.required)
    .every((f) => Boolean(mapping[f.key]?.trim()));
}

function cellFromMapping(
  headers: string[],
  cellsArr: string[],
  mapping: Record<string, string> | null,
  canonical: string,
): string {
  const source = mapping?.[canonical] ?? canonical;
  const idx = headers.findIndex(
    (h) => h === source || h.toLowerCase() === source.toLowerCase() || normalizeImportHeader(h) === normalizeImportHeader(source),
  );
  if (idx < 0) return '';
  return (cellsArr[idx] ?? '').trim();
}

export function parseCsvImportTable(bytes: Buffer): ImportTable {
  const lines = splitCsvRows(bytes.toString('utf8'));
  if (lines.length < 2) {
    throw new TenantAccessError(
      'IMPORT_EMPTY',
      'CSV must include a header and at least one data row',
    );
  }
  const headers = parseCsvLine(lines[0]!).map((h) => h.trim());
  return { headers, rows: lines.slice(1).map((line) => parseCsvLine(line)) };
}

export async function readImportTable(kind: 'csv' | 'xlsx', bytes: Buffer): Promise<ImportTable> {
  if (kind === 'xlsx') return parseXlsxImportTable(bytes);
  return parseCsvImportTable(bytes);
}

function importKindFromJob(detectedMime: string, filename: string): 'csv' | 'xlsx' {
  if (detectedMime === XLSX_MIME || filename.toLowerCase().endsWith('.xlsx')) return 'xlsx';
  return 'csv';
}

/** Excel-friendly CSV (UTF-8 BOM). */
export function studentImportSampleCsv(): string {
  const headers = [...REQUIRED_HEADERS, ...OPTIONAL_HEADERS].join(',');
  const example = [
    'Ada',
    'Okeke',
    '2014-03-03',
    '2026/2027 Academic Year',
    'JSS 1A',
    'Ngozi',
    'Okeke',
    'mother',
    'Ada',
    'parent@example.test',
    '08030000000',
  ].join(',');
  return `\uFEFF${headers}\n${example}\n`;
}

export function guardianImportSampleCsv(): string {
  const headers = [...GUARDIAN_IMPORT_REQUIRED, ...GUARDIAN_IMPORT_OPTIONAL].join(',');
  return `\uFEFF${headers}\nNgozi,Okeke,parent@example.test,08030000000,STU-2026-0001,mother\n`;
}

export function teacherImportSampleCsv(): string {
  const headers = [...TEACHER_IMPORT_REQUIRED, ...TEACHER_IMPORT_OPTIONAL].join(',');
  return `\uFEFF${headers}\nChinedu,Bassey,Subject teacher,Science,08031112222\n`;
}

export async function requireStudentImportAdmin(client: PoolClient, accountId: string): Promise<void> {
  await requireAdmin(client, accountId);
}

async function requireAdmin(client: PoolClient, accountId: string): Promise<void> {
  if (!(await accountHasRole(client, accountId, 'school_admin'))) {
    throw new TenantAccessError('IMPORT_ADMIN_REQUIRED', 'School administrator required');
  }
}

async function audit(
  client: PoolClient,
  accountId: string,
  action: string,
  entityId: string,
  summary: string,
): Promise<void> {
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,$3,'import_job',$4,$5)`,
    [newId(), accountId, action, entityId, summary],
  );
}

async function allocateImportNumber(client: PoolClient): Promise<string> {
  const yearKey = String(new Date().getUTCFullYear());
  await client.query(
    `INSERT INTO identifier_sequences (kind, year_key, next_value)
     VALUES ('import', $1, 1)
     ON CONFLICT (kind, year_key) DO NOTHING`,
    [yearKey],
  );
  const result = await client.query<{ n: number }>(
    `UPDATE identifier_sequences
     SET next_value = next_value + 1
     WHERE kind = 'import' AND year_key = $1
     RETURNING next_value - 1 AS n`,
    [yearKey],
  );
  const n = result.rows[0]?.n;
  if (!n) throw new TenantAccessError('IDENTIFIER_FAILED', 'Could not allocate import number');
  return `IMP-${yearKey}-${String(n).padStart(4, '0')}`;
}

function iso(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function mapJob(row: Record<string, unknown>): ImportJob {
  const status = row.status as ImportJobStatus;
  const validCount = Number(row.valid_count);
  const entityType = (row.entity_type as ImportEntityType) || 'students';
  const detectedHeaders = Array.isArray(row.detected_headers)
    ? (row.detected_headers as string[])
    : [];
  let columnMapping: Record<string, string> | null = null;
  const rawMap = row.column_mapping;
  if (rawMap && typeof rawMap === 'object' && !Array.isArray(rawMap)) {
    columnMapping = {};
    for (const [k, v] of Object.entries(rawMap as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim()) columnMapping[k] = v;
    }
  }
  return {
    id: String(row.id),
    importNumber: String(row.import_number),
    entityType,
    status,
    originalFilename: String(row.original_filename),
    detectedMime: String(row.detected_mime),
    byteSize: Number(row.byte_size),
    checksumSha256: String(row.checksum_sha256),
    rowCount: Number(row.row_count),
    validCount,
    invalidCount: Number(row.invalid_count),
    createdCount: Number(row.created_count),
    skippedCount: Number(row.skipped_count),
    failedCount: Number(row.failed_count),
    errorSummary: row.error_summary ? String(row.error_summary) : null,
    createdAt: iso(row.created_at) ?? '',
    validatedAt: iso(row.validated_at),
    committedAt: iso(row.committed_at),
    canCommit: (status === 'preview_ready' || status === 'validated') && validCount > 0,
    detectedHeaders,
    columnMapping,
    mappableFields: mappableFieldsFor(entityType),
    needsMapping: status === 'mapping_required',
  };
}

function mapRow(row: Record<string, unknown>): ImportJobRow {
  return {
    id: String(row.id),
    rowNumber: Number(row.row_number),
    rowStatus: row.row_status as ImportRowStatus,
    errorCode: row.error_code ? String(row.error_code) : null,
    errorMessage: row.error_message ? String(row.error_message) : null,
    plannedAction: row.planned_action ? String(row.planned_action) : null,
    previewGivenName: row.preview_given_name ? String(row.preview_given_name) : null,
    previewFamilyName: row.preview_family_name ? String(row.preview_family_name) : null,
    previewDateOfBirth: row.preview_date_of_birth ? String(row.preview_date_of_birth) : null,
    previewYearName: row.preview_year_name ? String(row.preview_year_name) : null,
    previewClassCode: row.preview_class_code ? String(row.preview_class_code) : null,
    resultStudentId: row.result_student_id ? String(row.result_student_id) : null,
  };
}

/** Parse a single CSV line respecting quoted fields. */
export function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

export function splitCsvRows(text: string): string[] {
  const normalized = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  return normalized.split('\n').filter((l, idx, arr) => !(idx === arr.length - 1 && l === ''));
}

type ParsedStudentRow = {
  rowNumber: number;
  cells: Record<string, string>;
  input: StudentDirectCreateInput | null;
  errorCode: string | null;
  errorMessage: string | null;
  plannedAction: string | null;
};

async function resolveYearAndClass(
  client: PoolClient,
  yearName: string,
  className: string,
): Promise<{ academicYearId: string; classGroupId: string } | { error: string }> {
  const year = await client.query(
    `SELECT id FROM academic_years WHERE lower(trim(name)) = lower(trim($1)) LIMIT 1`,
    [yearName],
  );
  if (!year.rows[0]) return { error: `academic year not found: ${yearName}` };
  const academicYearId = String(year.rows[0].id);
  const klass = await client.query(
    `SELECT id FROM class_groups
     WHERE academic_year_id = $1 AND lower(trim(name)) = lower(trim($2))
     LIMIT 1`,
    [academicYearId, className],
  );
  if (!klass.rows[0]) return { error: `class not found for year: ${className}` };
  return { academicYearId, classGroupId: String(klass.rows[0].id) };
}

async function validateStudentRows(
  client: PoolClient,
  headers: string[],
  dataRows: string[][],
  maxRows: number,
  mapping: Record<string, string> | null = null,
): Promise<ParsedStudentRow[]> {
  if (dataRows.length > maxRows) {
    throw new TenantAccessError('IMPORT_TOO_MANY_ROWS', `Row limit is ${maxRows}`);
  }
  const map = mapping ?? Object.fromEntries(REQUIRED_HEADERS.map((h) => [h, h]));
  for (const req of REQUIRED_HEADERS) {
    if (!map[req]) {
      throw new TenantAccessError('IMPORT_HEADER_MISSING', `Missing required column: ${req}`);
    }
  }
  const seenDup = new Set<string>();
  const results: ParsedStudentRow[] = [];

  for (let i = 0; i < dataRows.length; i++) {
    const rowNumber = i + 2; // 1-based including header
    const cellsArr = dataRows[i] ?? [];
    const cells: Record<string, string> = {};
    for (const h of [...REQUIRED_HEADERS, ...OPTIONAL_HEADERS]) {
      cells[h] = cellFromMapping(headers, cellsArr, map, h);
    }

    const preview = {
      rowNumber,
      cells,
      input: null as StudentDirectCreateInput | null,
      errorCode: null as string | null,
      errorMessage: null as string | null,
      plannedAction: null as string | null,
    };

    const missing = REQUIRED_HEADERS.filter((h) => !cells[h]);
    if (missing.length) {
      preview.errorCode = 'ROW_REQUIRED';
      preview.errorMessage = `Missing: ${missing.join(', ')}`;
      results.push(preview);
      continue;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cells.date_of_birth!)) {
      preview.errorCode = 'ROW_DATE';
      preview.errorMessage = 'date_of_birth must be YYYY-MM-DD';
      results.push(preview);
      continue;
    }
    const rel = cells.guardian_relationship!.toLowerCase();
    if (!['parent', 'mother', 'father', 'guardian', 'other'].includes(rel)) {
      preview.errorCode = 'ROW_RELATIONSHIP';
      preview.errorMessage = 'guardian_relationship invalid';
      results.push(preview);
      continue;
    }

    const dupKey = [
      cells.given_name!.toLowerCase(),
      cells.family_name!.toLowerCase(),
      cells.date_of_birth,
      cells.academic_year_name!.toLowerCase(),
    ].join('|');
    if (seenDup.has(dupKey)) {
      preview.errorCode = 'ROW_DUPLICATE_FILE';
      preview.errorMessage = 'Duplicate row within file';
      results.push(preview);
      continue;
    }
    seenDup.add(dupKey);

    const resolved = await resolveYearAndClass(
      client,
      cells.academic_year_name!,
      cells.class_name!,
    );
    if ('error' in resolved) {
      preview.errorCode = 'ROW_REF';
      preview.errorMessage = resolved.error;
      results.push(preview);
      continue;
    }

    // Conflict with existing student same name+dob (school-local uniqueness signal)
    const conflict = await client.query(
      `SELECT id FROM student_profiles
       WHERE lower(given_name) = lower($1)
         AND lower(family_name) = lower($2)
         AND date_of_birth = $3::date
       LIMIT 1`,
      [cells.given_name, cells.family_name, cells.date_of_birth],
    );
    if (conflict.rows[0]) {
      preview.errorCode = 'ROW_CONFLICT';
      preview.errorMessage = 'Student already exists with same name and date of birth';
      results.push(preview);
      continue;
    }

    preview.input = {
      givenName: cells.given_name!,
      familyName: cells.family_name!,
      preferredName: cells.preferred_name || null,
      dateOfBirth: cells.date_of_birth!,
      academicYearId: resolved.academicYearId,
      classGroupId: resolved.classGroupId,
      guardian: {
        givenName: cells.guardian_given_name!,
        familyName: cells.guardian_family_name!,
        relationship: rel,
        email: cells.guardian_email || null,
        phone: cells.guardian_phone || null,
      },
    };
    preview.plannedAction = 'create';
    results.push(preview);
  }
  return results;
}

type ParsedGuardianRow = {
  rowNumber: number;
  givenName: string;
  familyName: string;
  email: string | null;
  phone: string | null;
  admissionNumber: string;
  relationship: string;
  errorCode: string | null;
  errorMessage: string | null;
  plannedAction: string | null;
};

type ParsedTeacherRow = {
  rowNumber: number;
  givenName: string;
  familyName: string;
  jobTitle: string | null;
  department: string | null;
  phoneWhatsapp: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  plannedAction: string | null;
};

async function validateGuardianRows(
  client: PoolClient,
  headers: string[],
  dataRows: string[][],
  mapping: Record<string, string>,
  maxRows: number,
): Promise<ParsedGuardianRow[]> {
  if (dataRows.length > maxRows) {
    throw new TenantAccessError('IMPORT_TOO_MANY_ROWS', `Row limit is ${maxRows}`);
  }
  const out: ParsedGuardianRow[] = [];
  for (let i = 0; i < dataRows.length; i++) {
    const cellsArr = dataRows[i] ?? [];
    const givenName = cellFromMapping(headers, cellsArr, mapping, 'given_name');
    const familyName = cellFromMapping(headers, cellsArr, mapping, 'family_name');
    const email = cellFromMapping(headers, cellsArr, mapping, 'email') || null;
    const phone = cellFromMapping(headers, cellsArr, mapping, 'phone') || null;
    const admissionNumber = cellFromMapping(headers, cellsArr, mapping, 'student_admission_number');
    const relationship = cellFromMapping(headers, cellsArr, mapping, 'relationship').toLowerCase();
    const row: ParsedGuardianRow = {
      rowNumber: i + 2,
      givenName,
      familyName,
      email,
      phone,
      admissionNumber,
      relationship,
      errorCode: null,
      errorMessage: null,
      plannedAction: null,
    };
    if (!givenName || !familyName) {
      row.errorCode = 'ROW_REQUIRED';
      row.errorMessage = 'Missing given_name or family_name';
      out.push(row);
      continue;
    }
    if (admissionNumber) {
      if (!['parent', 'mother', 'father', 'guardian', 'other'].includes(relationship)) {
        row.errorCode = 'ROW_RELATIONSHIP';
        row.errorMessage = 'relationship required when linking a student';
        out.push(row);
        continue;
      }
      const stu = await client.query(
        `SELECT id FROM student_profiles WHERE admission_number = $1 LIMIT 1`,
        [admissionNumber],
      );
      if (!stu.rows[0]) {
        row.errorCode = 'ROW_REF';
        row.errorMessage = `student not found: ${admissionNumber}`;
        out.push(row);
        continue;
      }
    }
    row.plannedAction = admissionNumber ? 'upsert_and_link' : 'upsert';
    out.push(row);
  }
  return out;
}

async function validateTeacherRows(
  headers: string[],
  dataRows: string[][],
  mapping: Record<string, string>,
  maxRows: number,
): Promise<ParsedTeacherRow[]> {
  if (dataRows.length > maxRows) {
    throw new TenantAccessError('IMPORT_TOO_MANY_ROWS', `Row limit is ${maxRows}`);
  }
  const out: ParsedTeacherRow[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < dataRows.length; i++) {
    const cellsArr = dataRows[i] ?? [];
    const givenName = cellFromMapping(headers, cellsArr, mapping, 'given_name');
    const familyName = cellFromMapping(headers, cellsArr, mapping, 'family_name');
    const row: ParsedTeacherRow = {
      rowNumber: i + 2,
      givenName,
      familyName,
      jobTitle: cellFromMapping(headers, cellsArr, mapping, 'job_title') || null,
      department: cellFromMapping(headers, cellsArr, mapping, 'department') || null,
      phoneWhatsapp: cellFromMapping(headers, cellsArr, mapping, 'phone_whatsapp') || null,
      errorCode: null,
      errorMessage: null,
      plannedAction: null,
    };
    if (!givenName || !familyName) {
      row.errorCode = 'ROW_REQUIRED';
      row.errorMessage = 'Missing given_name or family_name';
      out.push(row);
      continue;
    }
    const key = `${givenName.toLowerCase()}|${familyName.toLowerCase()}`;
    if (seen.has(key)) {
      row.errorCode = 'ROW_DUPLICATE_FILE';
      row.errorMessage = 'Duplicate row within file';
      out.push(row);
      continue;
    }
    seen.add(key);
    row.plannedAction = 'create';
    out.push(row);
  }
  return out;
}

export async function uploadStudentImport(
  client: PoolClient,
  accountId: string,
  tenantId: string,
  input: {
    originalFilename: string;
    declaredMime: string | undefined;
    bytes: Buffer;
    entityType?: ImportEntityType;
  },
): Promise<{ job: ImportJob; rows: ImportJobRow[] }> {
  await requireAdmin(client, accountId);
  const validated = validateImportUpload({
    originalFilename: input.originalFilename,
    declaredMime: input.declaredMime,
    bytes: input.bytes,
    maxBytes: resolveImportMaxBytes(),
  });

  const scan = await getFileScanner().scan(input.bytes, validated.detectedMime);
  if (!scanAuthorizesAcceptance(scan)) {
    throw new TenantAccessError(
      scan.status === 'infected'
        ? 'IMPORT_SCAN_FAILED'
        : scan.status === 'unavailable'
          ? 'IMPORT_SCAN_UNAVAILABLE'
          : 'IMPORT_SCAN_FAILED',
      scan.status === 'unavailable'
        ? 'Malware scanner unavailable; import upload fails closed'
        : 'Import file failed security scan',
    );
  }

  const store = getPrivateObjectStore();
  const { storageKey } = await store.putObject({
    tenantId,
    bytes: input.bytes,
    contentType: validated.detectedMime,
  });

  const entityType: ImportEntityType =
    input.entityType === 'guardians' || input.entityType === 'teachers'
      ? input.entityType
      : 'students';
  const id = newId();
  const importNumber = await allocateImportNumber(client);
  await client.query(
    `INSERT INTO import_jobs (
       id, import_number, entity_type, status, original_filename, detected_mime,
       byte_size, checksum_sha256, storage_key, uploaded_by
     ) VALUES ($1,$2,$3,'validating',$4,$5,$6,$7,$8,$9)`,
    [
      id,
      importNumber,
      entityType,
      validated.safeOriginalFilename,
      validated.detectedMime,
      validated.byteSize,
      validated.checksumSha256,
      storageKey,
      accountId,
    ],
  );

  try {
    const table = await readImportTable(validated.kind === 'xlsx' ? 'xlsx' : 'csv', input.bytes);
    const headers = table.headers;
    const dupHeader = headers.find((h, i) => headers.indexOf(h) !== i);
    if (dupHeader) {
      throw new TenantAccessError('IMPORT_HEADER_DUPLICATE', `Duplicate column: ${dupHeader}`);
    }
    const auto = autoMapImportHeaders(headers, entityType);
    await client.query(
      `UPDATE import_jobs SET detected_headers = $2, column_mapping = $3::jsonb, updated_at = now() WHERE id = $1`,
      [id, headers, JSON.stringify(auto)],
    );
    if (!mappingCoversRequired(auto, entityType)) {
      await client.query(
        `UPDATE import_jobs
         SET status = 'mapping_required', row_count = $2, valid_count = 0, invalid_count = 0, updated_at = now()
         WHERE id = $1`,
        [id, table.rows.length],
      );
      await audit(client, accountId, 'import.upload', id, `${importNumber} ${entityType} mapping required`);
      return {
        job: await getImportJob(client, accountId, id),
        rows: await listImportRows(client, accountId, id),
      };
    }
    await persistValidatedImportRows(client, id, entityType, headers, table.rows, auto);
    await audit(
      client,
      accountId,
      'import.upload',
      id,
      `${importNumber} ${entityType} preview ready`,
    );
    return {
      job: await getImportJob(client, accountId, id),
      rows: await listImportRows(client, accountId, id),
    };
  } catch (err) {
    const message = err instanceof TenantAccessError ? err.message : 'Validation failed';
    const code = err instanceof TenantAccessError ? err.code : 'IMPORT_FAILED';
    await client.query(
      `UPDATE import_jobs
       SET status = 'failed', error_summary = $2, updated_at = now()
       WHERE id = $1`,
      [id, `${code}: ${message}`],
    );
    if (err instanceof TenantAccessError) throw err;
    throw new TenantAccessError('IMPORT_FAILED', 'Import validation failed');
  }
}

async function persistValidatedImportRows(
  client: PoolClient,
  jobId: string,
  entityType: ImportEntityType,
  headers: string[],
  dataRows: string[][],
  mapping: Record<string, string>,
): Promise<void> {
  await client.query(`DELETE FROM import_job_rows WHERE import_job_id = $1`, [jobId]);
  const maxRows = resolveImportMaxRows();
  let validCount = 0;
  let invalidCount = 0;
  let rowCount = 0;

  const insertRow = async (row: {
    rowNumber: number;
    errorCode: string | null;
    errorMessage: string | null;
    plannedAction: string | null;
    givenName: string | null;
    familyName: string | null;
    dob?: string | null;
    year?: string | null;
    klass?: string | null;
  }) => {
    const ok = !row.errorCode;
    if (ok) validCount++;
    else invalidCount++;
    rowCount++;
    await client.query(
      `INSERT INTO import_job_rows (
         id, import_job_id, row_number, row_status, error_code, error_message,
         planned_action, preview_given_name, preview_family_name, preview_date_of_birth,
         preview_year_name, preview_class_code
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        newId(),
        jobId,
        row.rowNumber,
        ok ? 'valid' : 'invalid',
        row.errorCode,
        row.errorMessage,
        row.plannedAction,
        row.givenName,
        row.familyName,
        row.dob ?? null,
        row.year ?? null,
        row.klass ?? null,
      ],
    );
  };

  if (entityType === 'students') {
    const parsed = await validateStudentRows(client, headers, dataRows, maxRows, mapping);
    for (const row of parsed) {
      await insertRow({
        rowNumber: row.rowNumber,
        errorCode: row.errorCode,
        errorMessage: row.errorMessage,
        plannedAction: row.plannedAction,
        givenName: row.cells.given_name || null,
        familyName: row.cells.family_name || null,
        dob: row.cells.date_of_birth || null,
        year: row.cells.academic_year_name || null,
        klass: row.cells.class_name || null,
      });
    }
  } else if (entityType === 'guardians') {
    const parsed = await validateGuardianRows(client, headers, dataRows, mapping, maxRows);
    for (const row of parsed) {
      await insertRow({
        rowNumber: row.rowNumber,
        errorCode: row.errorCode,
        errorMessage: row.errorMessage,
        plannedAction: row.plannedAction,
        givenName: row.givenName || null,
        familyName: row.familyName || null,
      });
    }
  } else {
    const parsed = await validateTeacherRows(headers, dataRows, mapping, maxRows);
    for (const row of parsed) {
      await insertRow({
        rowNumber: row.rowNumber,
        errorCode: row.errorCode,
        errorMessage: row.errorMessage,
        plannedAction: row.plannedAction,
        givenName: row.givenName || null,
        familyName: row.familyName || null,
        year: row.jobTitle,
        klass: row.department,
      });
    }
  }

  await client.query(
    `UPDATE import_jobs
     SET status = 'preview_ready',
         row_count = $2,
         valid_count = $3,
         invalid_count = $4,
         validated_at = now(),
         updated_at = now()
     WHERE id = $1`,
    [jobId, rowCount, validCount, invalidCount],
  );
}

export async function saveImportMapping(
  client: PoolClient,
  accountId: string,
  jobId: string,
  mapping: Record<string, string>,
): Promise<{ job: ImportJob; rows: ImportJobRow[] }> {
  await requireAdmin(client, accountId);
  const existing = await client.query(`SELECT * FROM import_jobs WHERE id = $1`, [jobId]);
  if (!existing.rows[0]) throw new TenantAccessError('IMPORT_NOT_FOUND', 'Import job not found');
  const job = mapJob(existing.rows[0] as Record<string, unknown>);
  if (job.status === 'committed') {
    throw new TenantAccessError('IMPORT_ALREADY_COMMITTED', 'Import already committed');
  }
  const clean: Record<string, string> = {};
  const allowed = new Set(job.mappableFields.map((f) => f.key));
  const usedSources = new Set<string>();
  for (const [key, source] of Object.entries(mapping)) {
    if (!allowed.has(key)) continue;
    const src = String(source ?? '').trim();
    if (!src) continue;
    if (usedSources.has(src.toLowerCase())) {
      throw new TenantAccessError('IMPORT_MAP_DUPLICATE', `Column mapped twice: ${src}`);
    }
    usedSources.add(src.toLowerCase());
    clean[key] = src;
  }
  if (!mappingCoversRequired(clean, job.entityType)) {
    throw new TenantAccessError('IMPORT_MAP_INCOMPLETE', 'Map every required field');
  }
  const obj = await getPrivateObjectStore().getObject(String(existing.rows[0].storage_key));
  const table = await readImportTable(
    importKindFromJob(job.detectedMime, job.originalFilename),
    obj.bytes,
  );
  const headers = table.headers;
  await client.query(
    `UPDATE import_jobs SET column_mapping = $2::jsonb, status = 'validating', updated_at = now() WHERE id = $1`,
    [jobId, JSON.stringify(clean)],
  );
  await persistValidatedImportRows(client, jobId, job.entityType, headers, table.rows, clean);
  await audit(client, accountId, 'import.map', jobId, `${job.importNumber} mapping saved`);
  return {
    job: await getImportJob(client, accountId, jobId),
    rows: await listImportRows(client, accountId, jobId),
  };
}

export async function listImportJobs(client: PoolClient, accountId: string): Promise<ImportJob[]> {
  await requireAdmin(client, accountId);
  const rows = await client.query(`SELECT * FROM import_jobs ORDER BY created_at DESC LIMIT 100`);
  return rows.rows.map((r) => mapJob(r as Record<string, unknown>));
}

export async function getImportJob(
  client: PoolClient,
  accountId: string,
  jobId: string,
): Promise<ImportJob> {
  await requireAdmin(client, accountId);
  const rows = await client.query(`SELECT * FROM import_jobs WHERE id = $1`, [jobId]);
  if (!rows.rows[0]) throw new TenantAccessError('IMPORT_NOT_FOUND', 'Import job not found');
  return mapJob(rows.rows[0] as Record<string, unknown>);
}

export async function listImportRows(
  client: PoolClient,
  accountId: string,
  jobId: string,
): Promise<ImportJobRow[]> {
  await getImportJob(client, accountId, jobId);
  const rows = await client.query(
    `SELECT * FROM import_job_rows WHERE import_job_id = $1 ORDER BY row_number ASC`,
    [jobId],
  );
  return rows.rows.map((r) => mapRow(r as Record<string, unknown>));
}

export function buildImportErrorCsv(rows: ImportJobRow[]): string {
  const header = [
    'row_number',
    'status',
    'error_code',
    'error_message',
    'given_name',
    'family_name',
  ];
  const lines = [header.join(',')];
  for (const r of rows) {
    if (r.rowStatus !== 'invalid' && r.rowStatus !== 'failed') continue;
    lines.push(
      [
        String(r.rowNumber),
        escapeCsvCell(r.rowStatus),
        escapeCsvCell(r.errorCode ?? ''),
        escapeCsvCell(r.errorMessage ?? ''),
        escapeCsvCell(r.previewGivenName ?? ''),
        escapeCsvCell(r.previewFamilyName ?? ''),
      ].join(','),
    );
  }
  return lines.join('\n') + '\n';
}

/**
 * Atomic commit of all currently-valid rows. Idempotent: repeating commit
 * on an already-committed job returns the prior result without duplicates.
 * Mid-batch failure rolls back all student inserts in this transaction.
 */
export async function commitStudentImportAtomic(
  client: PoolClient,
  accountId: string,
  jobId: string,
  idempotencyKey: string,
): Promise<ImportJob> {
  await requireAdmin(client, accountId);
  const key = idempotencyKey.trim();
  if (!key || key.length > 120) {
    throw new TenantAccessError('IMPORT_IDEMPOTENCY_REQUIRED', 'Idempotency key required');
  }

  const existing = await client.query(`SELECT * FROM import_jobs WHERE id = $1`, [jobId]);
  if (!existing.rows[0]) throw new TenantAccessError('IMPORT_NOT_FOUND', 'Import job not found');
  const prior = mapJob(existing.rows[0] as Record<string, unknown>);
  if (prior.status === 'committed') return prior;

  if (!prior.canCommit) {
    throw new TenantAccessError(
      'IMPORT_NOT_COMMITTABLE',
      prior.validCount === 0 ? 'No valid rows to commit' : 'Import is not in a committable state',
    );
  }

  await client.query('BEGIN');
  try {
    const locked = await client.query(`SELECT * FROM import_jobs WHERE id = $1 FOR UPDATE`, [
      jobId,
    ]);
    const job = mapJob(locked.rows[0] as Record<string, unknown>);
    if (job.status === 'committed') {
      await client.query('COMMIT');
      return job;
    }

    const storageKey = String((locked.rows[0] as { storage_key: string }).storage_key);
    const obj = await getPrivateObjectStore().getObject(storageKey);
    const table = await readImportTable(
      importKindFromJob(job.detectedMime, job.originalFilename),
      obj.bytes,
    );
    const headers = table.headers;
    const mapping = job.columnMapping ?? autoMapImportHeaders(headers, job.entityType);
    if (!mappingCoversRequired(mapping, job.entityType)) {
      throw new TenantAccessError('IMPORT_MAP_INCOMPLETE', 'Map every required field');
    }

    await client.query(
      `UPDATE import_jobs
       SET status = 'committing', commit_idempotency_key = $2, updated_at = now()
       WHERE id = $1`,
      [jobId, key],
    );

    let created = 0;
    if (job.entityType === 'students') {
      const parsed = await validateStudentRows(
        client,
        headers,
        table.rows,
        resolveImportMaxRows(),
        mapping,
      );
      const validInputs = parsed.filter((p) => p.input && !p.errorCode);
      if (validInputs.length === 0) {
        throw new TenantAccessError('IMPORT_NOT_COMMITTABLE', 'No valid rows to commit');
      }
      for (const row of validInputs) {
        const createdRow = await createStudentDirectInTransaction(client, accountId, row.input!);
        created++;
        await client.query(
          `UPDATE import_job_rows
           SET row_status = 'created', result_student_id = $3, result_record_id = $3
           WHERE import_job_id = $1 AND row_number = $2`,
          [jobId, row.rowNumber, createdRow.studentId],
        );
      }
    } else if (job.entityType === 'guardians') {
      const parsed = await validateGuardianRows(
        client,
        headers,
        table.rows,
        mapping,
        resolveImportMaxRows(),
      );
      const valid = parsed.filter((p) => !p.errorCode);
      if (valid.length === 0) {
        throw new TenantAccessError('IMPORT_NOT_COMMITTABLE', 'No valid rows to commit');
      }
      for (const row of valid) {
        let recordId: string;
        if (row.admissionNumber) {
          const stu = await client.query(
            `SELECT id FROM student_profiles WHERE admission_number = $1 LIMIT 1`,
            [row.admissionNumber],
          );
          const link = await linkGuardian(client, accountId, String(stu.rows[0].id), {
            givenName: row.givenName,
            familyName: row.familyName,
            relationship: row.relationship,
            email: row.email,
            phone: row.phone,
          });
          recordId = link.guardian.id;
        } else {
          const g = await upsertGuardian(client, accountId, {
            givenName: row.givenName,
            familyName: row.familyName,
            email: row.email,
            phone: row.phone,
          });
          recordId = g.id;
        }
        created++;
        await client.query(
          `UPDATE import_job_rows
           SET row_status = 'created', result_record_id = $3
           WHERE import_job_id = $1 AND row_number = $2`,
          [jobId, row.rowNumber, recordId],
        );
      }
    } else {
      const parsed = await validateTeacherRows(
        headers,
        table.rows,
        mapping,
        resolveImportMaxRows(),
      );
      const valid = parsed.filter((p) => !p.errorCode);
      if (valid.length === 0) {
        throw new TenantAccessError('IMPORT_NOT_COMMITTABLE', 'No valid rows to commit');
      }
      for (const row of valid) {
        const staff = await createStaffProfile(client, accountId, {
          givenName: row.givenName,
          familyName: row.familyName,
          jobTitle: row.jobTitle,
          department: row.department,
          phoneWhatsapp: row.phoneWhatsapp,
        });
        created++;
        await client.query(
          `UPDATE import_job_rows
           SET row_status = 'created', result_record_id = $3
           WHERE import_job_id = $1 AND row_number = $2`,
          [jobId, row.rowNumber, staff.id],
        );
      }
    }

    const skipped = job.invalidCount;
    await client.query(
      `UPDATE import_jobs
       SET status = 'committed',
           created_count = $2,
           skipped_count = $3,
           failed_count = 0,
           committed_at = now(),
           updated_at = now()
       WHERE id = $1`,
      [jobId, created, skipped],
    );
    await audit(
      client,
      accountId,
      'import.commit',
      jobId,
      `${job.importNumber} created=${created} skipped=${skipped}`,
    );
    await client.query('COMMIT');
    return getImportJob(client, accountId, jobId);
  } catch (err) {
    await client.query('ROLLBACK');
    try {
      await client.query(
        `UPDATE import_jobs
         SET status = CASE WHEN status = 'committed' THEN status ELSE 'failed' END,
             error_summary = $2,
             updated_at = now()
         WHERE id = $1 AND status <> 'committed'`,
        [
          jobId,
          err instanceof TenantAccessError ? `${err.code}: ${err.message}` : 'IMPORT_COMMIT_FAILED',
        ],
      );
    } catch {
      /* ignore */
    }
    if (err instanceof TenantAccessError) throw err;
    const pgCode = (err as { code?: string }).code;
    if (pgCode === '23505') {
      return getImportJob(client, accountId, jobId);
    }
    throw new TenantAccessError('IMPORT_COMMIT_FAILED', 'Import commit failed and was rolled back');
  }
}

export function importReversalDecision(
  status: ImportJobStatus,
  entityType: ImportEntityType,
): 'ok' | 'already' | 'unsupported' | 'not_committed' {
  if (entityType !== 'students') return 'unsupported';
  if (status === 'reversed') return 'already';
  if (status !== 'committed') return 'not_committed';
  return 'ok';
}

function schoolToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** Withdraw pupils created by a committed student import. Rows stay in the database. */
export async function reverseStudentImportAtomic(
  client: PoolClient,
  accountId: string,
  jobId: string,
): Promise<ImportJob> {
  await requireAdmin(client, accountId);
  const existing = await client.query(`SELECT * FROM import_jobs WHERE id = $1`, [jobId]);
  if (!existing.rows[0]) throw new TenantAccessError('IMPORT_NOT_FOUND', 'Import job not found');
  const prior = mapJob(existing.rows[0] as Record<string, unknown>);
  const decision = importReversalDecision(prior.status, prior.entityType);
  if (decision === 'already') return prior;
  if (decision === 'unsupported') {
    throw new TenantAccessError(
      'IMPORT_REVERSE_UNSUPPORTED',
      'Only a student import can be reversed',
    );
  }
  if (decision === 'not_committed') {
    throw new TenantAccessError('IMPORT_NOT_COMMITTED', 'Only a committed import can be reversed');
  }

  await client.query('BEGIN');
  try {
    const locked = await client.query(`SELECT * FROM import_jobs WHERE id = $1 FOR UPDATE`, [jobId]);
    const job = mapJob(locked.rows[0] as Record<string, unknown>);
    if (job.status === 'reversed') {
      await client.query('COMMIT');
      return job;
    }
    const created = await client.query<{ result_student_id: string; row_number: number }>(
      `SELECT result_student_id, row_number
       FROM import_job_rows
       WHERE import_job_id = $1 AND row_status = 'created' AND result_student_id IS NOT NULL`,
      [jobId],
    );
    const studentIds = created.rows.map((r) => String(r.result_student_id));
    if (studentIds.length > 0) {
      const blocked = await client.query(
        `SELECT 1
         WHERE EXISTS (SELECT 1 FROM attendance_records WHERE student_id = ANY($1::uuid[]))
            OR EXISTS (SELECT 1 FROM student_invoices WHERE student_id = ANY($1::uuid[]))
            OR EXISTS (SELECT 1 FROM fee_payments WHERE student_id = ANY($1::uuid[]))
            OR EXISTS (SELECT 1 FROM assessment_scores WHERE student_id = ANY($1::uuid[]))
            OR EXISTS (SELECT 1 FROM behaviour_incident_students WHERE student_id = ANY($1::uuid[]))
         LIMIT 1`,
        [studentIds],
      );
      if (blocked.rows[0]) {
        throw new TenantAccessError(
          'IMPORT_REVERSE_BLOCKED',
          'These pupils already have attendance, fees, marks, or a behaviour record. The import was not reversed.',
        );
      }
    }
    const today = schoolToday();
    for (const row of created.rows) {
      const studentId = String(row.result_student_id);
      const profile = await client.query<{ status: string }>(
        `SELECT status FROM student_profiles WHERE id = $1`,
        [studentId],
      );
      const status = profile.rows[0] ? String(profile.rows[0].status) : '';
      if (status === 'active') {
        await withdrawStudent(client, accountId, studentId, {
          withdrawalOn: today,
          reason: `Bulk enrolment reversed (${job.importNumber})`,
        });
      } else if (status !== 'withdrawn') {
        throw new TenantAccessError(
          'IMPORT_REVERSE_BLOCKED',
          'A pupil from this import is no longer active. The import was not reversed.',
        );
      }
      await client.query(
        `UPDATE import_job_rows SET row_status = 'reversed' WHERE import_job_id = $1 AND row_number = $2`,
        [jobId, row.row_number],
      );
    }
    await client.query(
      `UPDATE import_jobs SET status = 'reversed', updated_at = now() WHERE id = $1`,
      [jobId],
    );
    await audit(client, accountId, 'import.reverse', jobId, `${job.importNumber} reversed`);
    await client.query('COMMIT');
    return getImportJob(client, accountId, jobId);
  } catch (err) {
    await client.query('ROLLBACK');
    if (err instanceof TenantAccessError) throw err;
    throw new TenantAccessError('IMPORT_REVERSE_FAILED', 'Import reversal failed and was rolled back');
  }
}
