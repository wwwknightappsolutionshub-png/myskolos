import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';
import { resolveDocMaxBytes } from './file-limits.js';
import { validateDocumentUpload } from './file-validation.js';
import { getFileScanner, scanAuthorizesAcceptance } from './file-scan.js';
import { getPrivateObjectStore } from './file-storage.js';

export const TEACHING_SCHEME_LIBRARY_CAP = 200;
export const TEACHING_SCHEME_TEXT_MAX_CHARS = 200_000;
/** Engineering default for pasted / .txt schemes — not OD-25 product policy. */
export const TEACHING_SCHEME_TXT_MAX_BYTES = 10 * 1024 * 1024;

export type TeachingSchemeStatus =
  | 'draft'
  | 'submitted'
  | 'approved'
  | 'returned'
  | 'archived';

export type TeachingSchemeSource = 'paste' | 'file';

export type TeachingScheme = {
  id: string;
  title: string;
  classGroupId: string;
  className: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  academicYearId: string | null;
  academicYearName: string | null;
  sourceKind: TeachingSchemeSource;
  bodyText: string | null;
  originalFilename: string | null;
  detectedMime: string | null;
  byteSize: number | null;
  hasFile: boolean;
  downloadable: boolean;
  scanStatus: string | null;
  status: TeachingSchemeStatus;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
  mine: boolean;
};

export type TeachingSchemeOptions = {
  classes: Array<{ id: string; name: string; academicYearId: string }>;
  subjects: Array<{ id: string; code: string; name: string }>;
  years: Array<{ id: string; name: string }>;
  libraryCap: number;
  libraryUsed: number;
};

async function requireStaffWriter(client: PoolClient, accountId: string): Promise<{
  isAdmin: boolean;
}> {
  const isAdmin = await accountHasRole(client, accountId, 'school_admin');
  const isTeacher = await accountHasRole(client, accountId, 'teacher');
  if (!isAdmin && !isTeacher) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin or teacher required');
  }
  return { isAdmin };
}

async function requireAdmin(client: PoolClient, accountId: string): Promise<void> {
  if (!(await accountHasRole(client, accountId, 'school_admin'))) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
  }
}

function iso(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function mapRow(row: Record<string, unknown>, viewerAccountId: string): TeachingScheme {
  const status = row.status as TeachingSchemeStatus;
  const storageKey = row.storage_key ? String(row.storage_key) : null;
  const scanStatus = row.scan_status ? String(row.scan_status) : null;
  const hasFile = Boolean(storageKey);
  return {
    id: String(row.id),
    title: String(row.title),
    classGroupId: String(row.class_group_id),
    className: String(row.class_name),
    subjectId: String(row.subject_id),
    subjectCode: String(row.subject_code),
    subjectName: String(row.subject_name),
    academicYearId: row.academic_year_id ? String(row.academic_year_id) : null,
    academicYearName: row.academic_year_name ? String(row.academic_year_name) : null,
    sourceKind: row.source_kind as TeachingSchemeSource,
    bodyText: row.body_text != null ? String(row.body_text) : null,
    originalFilename: row.original_filename ? String(row.original_filename) : null,
    detectedMime: row.detected_mime ? String(row.detected_mime) : null,
    byteSize: row.byte_size != null ? Number(row.byte_size) : null,
    hasFile,
    downloadable: hasFile && scanStatus === 'clean' && Boolean(storageKey),
    scanStatus,
    status,
    reviewNote: row.review_note != null ? String(row.review_note) : null,
    reviewedAt: iso(row.reviewed_at),
    createdBy: String(row.created_by),
    createdByName: String(row.created_by_name ?? 'Staff'),
    createdAt: iso(row.created_at) ?? '',
    updatedAt: iso(row.updated_at) ?? '',
    submittedAt: iso(row.submitted_at),
    mine: String(row.created_by) === viewerAccountId,
  };
}

const LIST_SQL = `
  SELECT ts.*,
         cg.name AS class_name,
         s.code AS subject_code,
         s.name AS subject_name,
         ay.name AS academic_year_name,
         COALESCE(sa.display_name, sa.email_normalized, 'Staff') AS created_by_name
  FROM teaching_schemes ts
  JOIN class_groups cg ON cg.id = ts.class_group_id
  JOIN subjects s ON s.id = ts.subject_id
  LEFT JOIN academic_years ay ON ay.id = ts.academic_year_id
  JOIN school_accounts sa ON sa.id = ts.created_by
`;

async function countActive(client: PoolClient): Promise<number> {
  const r = await client.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM teaching_schemes WHERE status <> 'archived'`,
  );
  return Number(r.rows[0]?.n ?? 0);
}

async function assertUnderCap(client: PoolClient): Promise<void> {
  const used = await countActive(client);
  if (used >= TEACHING_SCHEME_LIBRARY_CAP) {
    throw new TenantAccessError(
      'SCHEME_LIBRARY_FULL',
      `Library limit reached (${TEACHING_SCHEME_LIBRARY_CAP})`,
    );
  }
}

async function assertClassSubject(
  client: PoolClient,
  classGroupId: string,
  subjectId: string,
  academicYearId: string | null,
): Promise<void> {
  const cls = await client.query(`SELECT id FROM class_groups WHERE id = $1`, [classGroupId]);
  if (!cls.rows[0]) throw new TenantAccessError('SCHEME_CLASS_INVALID', 'Unknown class');
  const sub = await client.query(
    `SELECT id FROM subjects WHERE id = $1 AND active = true`,
    [subjectId],
  );
  if (!sub.rows[0]) throw new TenantAccessError('SCHEME_SUBJECT_INVALID', 'Unknown subject');
  if (academicYearId) {
    const yr = await client.query(`SELECT id FROM academic_years WHERE id = $1`, [academicYearId]);
    if (!yr.rows[0]) throw new TenantAccessError('SCHEME_YEAR_INVALID', 'Unknown academic year');
  }
}

function normalizeTitle(raw: string): string {
  const title = String(raw ?? '').trim().slice(0, 160);
  if (!title) throw new TenantAccessError('SCHEME_TITLE_REQUIRED', 'Title is required');
  return title;
}

function normalizeBodyText(raw: string): string {
  const text = String(raw ?? '').replace(/\r\n/g, '\n').trim();
  if (!text) throw new TenantAccessError('SCHEME_BODY_REQUIRED', 'Scheme text is required');
  if (text.length > TEACHING_SCHEME_TEXT_MAX_CHARS) {
    throw new TenantAccessError('SCHEME_BODY_TOO_LONG', 'Scheme text is too long');
  }
  return text;
}

function normalizeTxtFilename(raw: string): string {
  const base = raw.replace(/\\/g, '/').split('/').pop() ?? '';
  const cleaned = base.replace(/[<>:"|?*\x00-\x1f]/g, '_').trim();
  if (!cleaned.toLowerCase().endsWith('.txt')) {
    throw new TenantAccessError('SCHEME_FILE_TYPE', 'Plain text uploads must use .txt');
  }
  return cleaned.slice(0, 180);
}

function decodePlainText(bytes: Buffer): string {
  if (!bytes.length) throw new TenantAccessError('FILE_EMPTY', 'Empty upload rejected');
  if (bytes.length > TEACHING_SCHEME_TXT_MAX_BYTES) {
    throw new TenantAccessError('FILE_TOO_LARGE', 'Upload exceeds size limit');
  }
  if (bytes.includes(0)) {
    throw new TenantAccessError('SCHEME_FILE_BINARY', 'Text file must be UTF-8 without null bytes');
  }
  const sample = bytes.subarray(0, Math.min(bytes.length, 4096)).toString('utf8');
  for (const ch of sample) {
    const code = ch.charCodeAt(0);
    if (code < 32 && code !== 9 && code !== 10 && code !== 13) {
      throw new TenantAccessError('SCHEME_FILE_BINARY', 'Text file contains control characters');
    }
  }
  return normalizeBodyText(bytes.toString('utf8'));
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
     VALUES ($1,$2,$3,'teaching_scheme',$4,$5)`,
    [newId(), accountId, action, entityId, summary],
  );
}

export async function getTeachingSchemeOptions(
  client: PoolClient,
  accountId: string,
): Promise<TeachingSchemeOptions> {
  await requireStaffWriter(client, accountId);
  const [classes, subjects, years, used] = await Promise.all([
    client.query<{ id: string; name: string; academic_year_id: string }>(
      `SELECT c.id, c.name, c.academic_year_id
       FROM class_groups c
       LEFT JOIN grade_levels g ON g.id = c.grade_level_id
       ORDER BY COALESCE(g.sequence_no, 2147483647) ASC, c.name ASC`,
    ),
    client.query<{ id: string; code: string; name: string }>(
      `SELECT id, code, name FROM subjects WHERE active = true ORDER BY code ASC`,
    ),
    client.query<{ id: string; name: string }>(
      `SELECT id, name FROM academic_years ORDER BY starts_on DESC NULLS LAST, name ASC`,
    ),
    countActive(client),
  ]);
  return {
    classes: classes.rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      academicYearId: String(r.academic_year_id),
    })),
    subjects: subjects.rows.map((r) => ({
      id: String(r.id),
      code: String(r.code),
      name: String(r.name),
    })),
    years: years.rows.map((r) => ({ id: String(r.id), name: String(r.name) })),
    libraryCap: TEACHING_SCHEME_LIBRARY_CAP,
    libraryUsed: used,
  };
}

export async function listTeachingSchemes(
  client: PoolClient,
  accountId: string,
  opts: { q?: string; status?: string } = {},
): Promise<{ schemes: TeachingScheme[]; libraryUsed: number; libraryCap: number }> {
  const { isAdmin } = await requireStaffWriter(client, accountId);
  const params: unknown[] = [];
  const where: string[] = [`ts.status <> 'archived'`];
  if (!isAdmin) {
    params.push(accountId);
    where.push(`ts.created_by = $${params.length}`);
  }
  if (opts.status && opts.status !== 'all') {
    params.push(opts.status);
    where.push(`ts.status = $${params.length}`);
  }
  if (opts.q?.trim()) {
    params.push(`%${opts.q.trim().toLowerCase()}%`);
    where.push(
      `(lower(ts.title) LIKE $${params.length} OR lower(cg.name) LIKE $${params.length} OR lower(s.name) LIKE $${params.length} OR lower(s.code) LIKE $${params.length})`,
    );
  }
  const rows = await client.query(
    `${LIST_SQL} WHERE ${where.join(' AND ')} ORDER BY ts.created_at DESC LIMIT 200`,
    params,
  );
  const libraryUsed = await countActive(client);
  return {
    schemes: rows.rows.map((r) => mapRow(r, accountId)),
    libraryUsed,
    libraryCap: TEACHING_SCHEME_LIBRARY_CAP,
  };
}

export async function getTeachingScheme(
  client: PoolClient,
  accountId: string,
  schemeId: string,
): Promise<TeachingScheme> {
  const { isAdmin } = await requireStaffWriter(client, accountId);
  const rows = await client.query(`${LIST_SQL} WHERE ts.id = $1`, [schemeId]);
  const row = rows.rows[0];
  if (!row) throw new TenantAccessError('SCHEME_NOT_FOUND', 'Scheme not found');
  if (!isAdmin && String(row.created_by) !== accountId) {
    throw new TenantAccessError('SCHEME_FORBIDDEN', 'Not allowed to view this scheme');
  }
  return mapRow(row, accountId);
}

export async function createTeachingSchemePaste(
  client: PoolClient,
  accountId: string,
  input: {
    title: string;
    classGroupId: string;
    subjectId: string;
    academicYearId?: string | null;
    bodyText: string;
    submit?: boolean;
  },
): Promise<TeachingScheme> {
  await requireStaffWriter(client, accountId);
  await assertUnderCap(client);
  const title = normalizeTitle(input.title);
  const bodyText = normalizeBodyText(input.bodyText);
  const classGroupId = String(input.classGroupId ?? '');
  const subjectId = String(input.subjectId ?? '');
  const academicYearId = input.academicYearId ? String(input.academicYearId) : null;
  await assertClassSubject(client, classGroupId, subjectId, academicYearId);
  const id = newId();
  const submit = Boolean(input.submit);
  const status: TeachingSchemeStatus = submit ? 'submitted' : 'draft';
  await client.query(
    `INSERT INTO teaching_schemes (
       id, title, class_group_id, subject_id, academic_year_id, source_kind, body_text,
       status, created_by, submitted_at
     ) VALUES ($1,$2,$3,$4,$5,'paste',$6,$7,$8,$9::timestamptz)`,
    [
      id,
      title,
      classGroupId,
      subjectId,
      academicYearId,
      bodyText,
      status,
      accountId,
      submit ? new Date().toISOString() : null,
    ],
  );
  await audit(
    client,
    accountId,
    submit ? 'teaching_scheme.submit' : 'teaching_scheme.create',
    id,
    `${submit ? 'Submitted' : 'Drafted'} paste scheme “${title}”`,
  );
  return getTeachingScheme(client, accountId, id);
}

export async function createTeachingSchemeFile(
  client: PoolClient,
  accountId: string,
  tenantId: string,
  input: {
    title: string;
    classGroupId: string;
    subjectId: string;
    academicYearId?: string | null;
    originalFilename: string;
    declaredMime: string | undefined;
    bytes: Buffer;
    submit?: boolean;
  },
): Promise<TeachingScheme> {
  await requireStaffWriter(client, accountId);
  await assertUnderCap(client);
  const title = normalizeTitle(input.title);
  const classGroupId = String(input.classGroupId ?? '');
  const subjectId = String(input.subjectId ?? '');
  const academicYearId = input.academicYearId ? String(input.academicYearId) : null;
  await assertClassSubject(client, classGroupId, subjectId, academicYearId);

  const lower = input.originalFilename.toLowerCase();
  let bodyText: string | null = null;
  let originalFilename: string | null = null;
  let detectedMime: string | null = null;
  let byteSize: number | null = null;
  let checksum: string | null = null;
  let storageKey: string | null = null;
  let scanStatus: string | null = null;
  let scanEngine: string | null = null;
  let scanDetail: string | null = null;

  if (lower.endsWith('.txt') || (input.declaredMime ?? '').includes('text/plain')) {
    originalFilename = normalizeTxtFilename(input.originalFilename);
    bodyText = decodePlainText(input.bytes);
    detectedMime = 'text/plain';
    byteSize = input.bytes.length;
    checksum = createHash('sha256').update(input.bytes).digest('hex');
    scanStatus = 'clean';
    scanEngine = 'text_inline';
    scanDetail = 'UTF-8 plain text stored inline (no binary object)';
  } else {
    const validated = validateDocumentUpload({
      originalFilename: input.originalFilename,
      declaredMime: input.declaredMime,
      bytes: input.bytes,
      maxBytes: Math.max(resolveDocMaxBytes(), TEACHING_SCHEME_TXT_MAX_BYTES),
    });
    if (validated.kind !== 'pdf') {
      throw new TenantAccessError(
        'SCHEME_FILE_TYPE',
        'Use a PDF with selectable text, or a plain text (.txt) file',
      );
    }
    const store = getPrivateObjectStore();
    const put = await store.putObject({
      tenantId,
      bytes: input.bytes,
      contentType: validated.detectedMime,
    });
    const scanner = getFileScanner();
    const scan = await scanner.scan(input.bytes, validated.detectedMime);
    if (scan.contentSha256 && scan.contentSha256 !== validated.checksumSha256) {
      throw new TenantAccessError(
        'SCHEME_SCAN_HASH_MISMATCH',
        'Scanner content hash does not match uploaded bytes',
      );
    }
    if (!scanAuthorizesAcceptance(scan)) {
      throw new TenantAccessError(
        'SCHEME_SCAN_REJECTED',
        scan.status === 'infected'
          ? 'Upload rejected by malware scan'
          : 'File scanner unavailable or did not authorize acceptance (fail closed)',
      );
    }
    originalFilename = validated.safeOriginalFilename;
    detectedMime = validated.detectedMime;
    byteSize = validated.byteSize;
    checksum = validated.checksumSha256;
    storageKey = put.storageKey;
    scanStatus = scan.status;
    scanEngine = scan.engine;
    scanDetail = scan.detail;
  }

  const id = newId();
  const submit = Boolean(input.submit);
  const status: TeachingSchemeStatus = submit ? 'submitted' : 'draft';
  await client.query(
    `INSERT INTO teaching_schemes (
       id, title, class_group_id, subject_id, academic_year_id, source_kind, body_text,
       original_filename, detected_mime, byte_size, checksum_sha256, storage_key,
       scan_status, scan_engine, scan_detail, status, created_by, submitted_at
     ) VALUES (
       $1,$2,$3,$4,$5,'file',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::timestamptz
     )`,
    [
      id,
      title,
      classGroupId,
      subjectId,
      academicYearId,
      bodyText,
      originalFilename,
      detectedMime,
      byteSize,
      checksum,
      storageKey,
      scanStatus,
      scanEngine,
      scanDetail,
      status,
      accountId,
      submit ? new Date().toISOString() : null,
    ],
  );
  await audit(
    client,
    accountId,
    submit ? 'teaching_scheme.submit' : 'teaching_scheme.create',
    id,
    `${submit ? 'Submitted' : 'Drafted'} file scheme “${title}”`,
  );
  return getTeachingScheme(client, accountId, id);
}

export async function submitTeachingScheme(
  client: PoolClient,
  accountId: string,
  schemeId: string,
): Promise<TeachingScheme> {
  const scheme = await getTeachingScheme(client, accountId, schemeId);
  if (!scheme.mine && !(await accountHasRole(client, accountId, 'school_admin'))) {
    throw new TenantAccessError('SCHEME_FORBIDDEN', 'Not allowed to submit this scheme');
  }
  if (scheme.status !== 'draft' && scheme.status !== 'returned') {
    throw new TenantAccessError('SCHEME_STATUS', 'Only draft or returned schemes can be submitted');
  }
  await client.query(
    `UPDATE teaching_schemes
     SET status = 'submitted', submitted_at = now(), updated_at = now(),
         review_note = NULL, reviewed_by = NULL, reviewed_at = NULL
     WHERE id = $1`,
    [schemeId],
  );
  await audit(client, accountId, 'teaching_scheme.submit', schemeId, `Submitted “${scheme.title}”`);
  return getTeachingScheme(client, accountId, schemeId);
}

export async function reviewTeachingScheme(
  client: PoolClient,
  accountId: string,
  schemeId: string,
  input: { decision: 'approved' | 'returned'; reviewNote?: string | null },
): Promise<TeachingScheme> {
  await requireAdmin(client, accountId);
  const scheme = await getTeachingScheme(client, accountId, schemeId);
  if (scheme.status !== 'submitted') {
    throw new TenantAccessError('SCHEME_STATUS', 'Only submitted schemes can be reviewed');
  }
  const note = String(input.reviewNote ?? '').trim().slice(0, 2000);
  if (input.decision === 'returned' && !note) {
    throw new TenantAccessError('SCHEME_REVIEW_NOTE', 'A review note is required when returning');
  }
  await client.query(
    `UPDATE teaching_schemes
     SET status = $2, review_note = $3, reviewed_by = $4, reviewed_at = now(), updated_at = now()
     WHERE id = $1`,
    [schemeId, input.decision, note || null, accountId],
  );
  await audit(
    client,
    accountId,
    `teaching_scheme.${input.decision}`,
    schemeId,
    `${input.decision === 'approved' ? 'Approved' : 'Returned'} “${scheme.title}”`,
  );
  return getTeachingScheme(client, accountId, schemeId);
}

export async function archiveTeachingScheme(
  client: PoolClient,
  accountId: string,
  schemeId: string,
): Promise<void> {
  const { isAdmin } = await requireStaffWriter(client, accountId);
  const scheme = await getTeachingScheme(client, accountId, schemeId);
  if (!isAdmin && !scheme.mine) {
    throw new TenantAccessError('SCHEME_FORBIDDEN', 'Not allowed to archive this scheme');
  }
  if (scheme.status === 'submitted' && !isAdmin) {
    throw new TenantAccessError('SCHEME_STATUS', 'Submitted schemes cannot be archived by author');
  }
  await client.query(
    `UPDATE teaching_schemes SET status = 'archived', updated_at = now() WHERE id = $1`,
    [schemeId],
  );
  await audit(client, accountId, 'teaching_scheme.archive', schemeId, `Archived “${scheme.title}”`);
}

export async function downloadTeachingSchemeFile(
  client: PoolClient,
  accountId: string,
  schemeId: string,
): Promise<{ bytes: Buffer; filename: string; mime: string }> {
  const scheme = await getTeachingScheme(client, accountId, schemeId);
  if (!scheme.downloadable || !scheme.originalFilename || !scheme.detectedMime) {
    throw new TenantAccessError('SCHEME_NOT_DOWNLOADABLE', 'File is not available for download');
  }
  const row = await client.query<{ storage_key: string }>(
    `SELECT storage_key FROM teaching_schemes WHERE id = $1`,
    [schemeId],
  );
  const key = row.rows[0]?.storage_key;
  if (!key) throw new TenantAccessError('SCHEME_NOT_DOWNLOADABLE', 'File is not available');
  const store = getPrivateObjectStore();
  const got = await store.getObject(key);
  return {
    bytes: got.bytes,
    filename: scheme.originalFilename,
    mime: scheme.detectedMime,
  };
}
