import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';
import { resolveDocMaxBytes } from './file-limits.js';
import { validateDocumentUpload } from './file-validation.js';
import { getFileScanner, scanAuthorizesAcceptance, type ScanStatus } from './file-scan.js';
import { getPrivateObjectStore } from './file-storage.js';
import { staffProfileForAccount } from './staff.js';

export type DocumentCategory = 'general' | 'student' | 'staff' | 'admission';
export type DocumentOwnerType = 'school' | 'student' | 'staff' | 'guardian' | 'application';
export type DocumentLifecycle = 'quarantine' | 'accepted' | 'rejected' | 'archived';

export interface SchoolDocument {
  id: string;
  documentNumber: string;
  category: DocumentCategory;
  title: string;
  originalFilename: string;
  detectedMime: string;
  byteSize: number;
  checksumSha256: string;
  ownerType: DocumentOwnerType;
  ownerId: string | null;
  lifecycle: DocumentLifecycle;
  scanStatus: ScanStatus;
  scanEngine: string | null;
  scanDetail: string | null;
  rejectionReason: string | null;
  uploadedAt: string;
  acceptedAt: string | null;
  rejectedAt: string | null;
  archivedAt: string | null;
  downloadable: boolean;
}

const CATEGORIES = new Set<DocumentCategory>(['general', 'student', 'staff', 'admission']);
const OWNER_TYPES = new Set<DocumentOwnerType>([
  'school',
  'student',
  'staff',
  'guardian',
  'application',
]);

async function requireAdmin(client: PoolClient, accountId: string): Promise<void> {
  if (!(await accountHasRole(client, accountId, 'school_admin'))) {
    throw new TenantAccessError('DOC_ADMIN_REQUIRED', 'School administrator required');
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
     VALUES ($1,$2,$3,'document',$4,$5)`,
    [newId(), accountId, action, entityId, summary],
  );
}

async function allocateDocumentNumber(client: PoolClient): Promise<string> {
  const yearKey = String(new Date().getUTCFullYear());
  await client.query(
    `INSERT INTO identifier_sequences (kind, year_key, next_value)
     VALUES ('document', $1, 1)
     ON CONFLICT (kind, year_key) DO NOTHING`,
    [yearKey],
  );
  const result = await client.query<{ n: number }>(
    `UPDATE identifier_sequences
     SET next_value = next_value + 1
     WHERE kind = 'document' AND year_key = $1
     RETURNING next_value - 1 AS n`,
    [yearKey],
  );
  const n = result.rows[0]?.n;
  if (!n) throw new TenantAccessError('IDENTIFIER_FAILED', 'Could not allocate document number');
  return `DOC-${yearKey}-${String(n).padStart(4, '0')}`;
}

function iso(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function mapRow(row: Record<string, unknown>): SchoolDocument {
  const lifecycle = row.lifecycle as DocumentLifecycle;
  const scanStatus = row.scan_status as ScanStatus;
  return {
    id: String(row.id),
    documentNumber: String(row.document_number),
    category: row.category as DocumentCategory,
    title: String(row.title),
    originalFilename: String(row.original_filename),
    detectedMime: String(row.detected_mime),
    byteSize: Number(row.byte_size),
    checksumSha256: String(row.checksum_sha256),
    ownerType: row.owner_type as DocumentOwnerType,
    ownerId: row.owner_id ? String(row.owner_id) : null,
    lifecycle,
    scanStatus,
    scanEngine: row.scan_engine ? String(row.scan_engine) : null,
    scanDetail: row.scan_detail ? String(row.scan_detail) : null,
    rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
    uploadedAt: iso(row.uploaded_at) ?? '',
    acceptedAt: iso(row.accepted_at),
    rejectedAt: iso(row.rejected_at),
    archivedAt: iso(row.archived_at),
    downloadable: lifecycle === 'accepted' && scanStatus === 'clean',
  };
}

/** Public API shape — never includes storage_key. */
export function publicDocument(doc: SchoolDocument): Omit<SchoolDocument, never> {
  return { ...doc };
}

async function assertOwnerExists(
  client: PoolClient,
  ownerType: DocumentOwnerType,
  ownerId: string | null,
): Promise<void> {
  if (ownerType === 'school') {
    if (ownerId)
      throw new TenantAccessError('DOC_OWNER_INVALID', 'School documents have no owner id');
    return;
  }
  if (!ownerId) throw new TenantAccessError('DOC_OWNER_REQUIRED', 'Owner id required');
  if (ownerType === 'student') {
    const r = await client.query(`SELECT 1 FROM student_profiles WHERE id = $1`, [ownerId]);
    if (!r.rows[0]) throw new TenantAccessError('DOC_OWNER_NOT_FOUND', 'Student not found');
  } else if (ownerType === 'staff') {
    const r = await client.query(`SELECT 1 FROM staff_profiles WHERE id = $1`, [ownerId]);
    if (!r.rows[0]) throw new TenantAccessError('DOC_OWNER_NOT_FOUND', 'Staff not found');
  } else if (ownerType === 'guardian') {
    const r = await client.query(`SELECT 1 FROM guardians WHERE id = $1`, [ownerId]);
    if (!r.rows[0]) throw new TenantAccessError('DOC_OWNER_NOT_FOUND', 'Guardian not found');
  } else if (ownerType === 'application') {
    const r = await client.query(`SELECT 1 FROM admission_applications WHERE id = $1`, [ownerId]);
    if (!r.rows[0]) throw new TenantAccessError('DOC_OWNER_NOT_FOUND', 'Application not found');
  }
}

export async function uploadSchoolDocument(
  client: PoolClient,
  accountId: string,
  tenantId: string,
  input: {
    title: string;
    category: string;
    ownerType: string;
    ownerId?: string | null;
    originalFilename: string;
    declaredMime: string | undefined;
    bytes: Buffer;
    allowOwnStaffPhoto?: boolean;
    maxBytes?: number;
    imageOnly?: boolean;
  },
): Promise<SchoolDocument> {
  const linkedStaff = await staffProfileForAccount(client, accountId);
  const ownStaffPhoto =
    Boolean(input.allowOwnStaffPhoto) ||
    (input.ownerType === 'staff' && Boolean(linkedStaff) && input.ownerId === linkedStaff?.id);
  if (!ownStaffPhoto) {
    await requireAdmin(client, accountId);
  }
  const title = input.title.trim();
  if (!title || title.length > 160) {
    throw new TenantAccessError('DOC_INVALID', 'title required (max 160)');
  }
  if (!CATEGORIES.has(input.category as DocumentCategory)) {
    throw new TenantAccessError('DOC_CATEGORY_INVALID', 'Unknown document category');
  }
  if (!OWNER_TYPES.has(input.ownerType as DocumentOwnerType)) {
    throw new TenantAccessError('DOC_OWNER_INVALID', 'Unknown owner type');
  }
  const ownerType = input.ownerType as DocumentOwnerType;
  const ownerId = input.ownerId ?? null;
  await assertOwnerExists(client, ownerType, ownerId);

  const cap = input.maxBytes
    ? Math.min(resolveDocMaxBytes(), input.maxBytes)
    : resolveDocMaxBytes();
  const validated = validateDocumentUpload({
    originalFilename: input.originalFilename,
    declaredMime: input.declaredMime,
    bytes: input.bytes,
    maxBytes: cap,
  });
  if (input.imageOnly && validated.kind !== 'jpeg' && validated.kind !== 'png') {
    throw new TenantAccessError('DOC_TYPE_INVALID', 'Student photo must be a JPG or PNG');
  }

  const store = getPrivateObjectStore();
  const { storageKey } = await store.putObject({
    tenantId,
    bytes: input.bytes,
    contentType: validated.detectedMime,
  });

  const scanner = getFileScanner();
  const scan = await scanner.scan(input.bytes, validated.detectedMime);
  // Acceptance requires an authorizing trusted malware verdict — never built-in alone.
  if (scan.contentSha256 && scan.contentSha256 !== validated.checksumSha256) {
    throw new TenantAccessError(
      'DOC_SCAN_HASH_MISMATCH',
      'Scanner content hash does not match uploaded bytes',
    );
  }

  let lifecycle: DocumentLifecycle;
  let acceptedAt: string | null = null;
  let rejectedAt: string | null = null;
  let rejectionReason: string | null = null;

  if (scanAuthorizesAcceptance(scan)) {
    lifecycle = 'accepted';
    acceptedAt = new Date().toISOString();
  } else if (scan.status === 'infected') {
    lifecycle = 'rejected';
    rejectedAt = new Date().toISOString();
    rejectionReason = 'Malware scan reported infected content';
  } else {
    // unavailable / failed / clean-without-authorization → stay quarantined
    lifecycle = 'quarantine';
  }

  const id = newId();
  const documentNumber = await allocateDocumentNumber(client);
  await client.query(
    `INSERT INTO school_documents (
       id, document_number, category, title, original_filename, detected_mime, byte_size,
       checksum_sha256, storage_key, owner_type, owner_id, lifecycle, scan_status,
       scan_engine, scan_detail, rejection_reason, uploaded_by, accepted_at, rejected_at
     ) VALUES (
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,
       $18::timestamptz,$19::timestamptz
     )`,
    [
      id,
      documentNumber,
      input.category,
      title,
      validated.safeOriginalFilename,
      validated.detectedMime,
      validated.byteSize,
      validated.checksumSha256,
      storageKey,
      ownerType,
      ownerId,
      lifecycle,
      scan.status,
      scan.engine,
      scan.detail,
      rejectionReason,
      accountId,
      acceptedAt,
      rejectedAt,
    ],
  );
  await audit(
    client,
    accountId,
    'document.upload',
    id,
    `Uploaded ${documentNumber} lifecycle=${lifecycle} scan=${scan.status}`,
  );
  const created = await client.query(`SELECT * FROM school_documents WHERE id = $1`, [id]);
  if (!created.rows[0]) throw new TenantAccessError('DOC_NOT_FOUND', 'document not found');
  return mapRow(created.rows[0] as Record<string, unknown>);
}

export async function listSchoolDocuments(
  client: PoolClient,
  accountId: string,
  opts: {
    q?: string | undefined;
    lifecycle?: string | undefined;
    ownerType?: string | undefined;
    ownerId?: string | undefined;
  } = {},
): Promise<SchoolDocument[]> {
  await requireAdmin(client, accountId);
  const params: unknown[] = [];
  const where: string[] = [];
  if (opts.lifecycle) {
    params.push(opts.lifecycle);
    where.push(`lifecycle = $${params.length}`);
  }
  if (opts.ownerType && OWNER_TYPES.has(opts.ownerType as DocumentOwnerType)) {
    params.push(opts.ownerType);
    where.push(`owner_type = $${params.length}`);
  }
  if (opts.ownerId) {
    params.push(opts.ownerId);
    where.push(`owner_id = $${params.length}::uuid`);
  }
  if (opts.q?.trim()) {
    params.push(`%${opts.q.trim().toLowerCase()}%`);
    where.push(
      `(lower(title) LIKE $${params.length} OR lower(document_number) LIKE $${params.length} OR lower(original_filename) LIKE $${params.length})`,
    );
  }
  const sql = `SELECT * FROM school_documents
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY uploaded_at DESC
    LIMIT 200`;
  const rows = await client.query(sql, params);
  return rows.rows.map((r) => mapRow(r as Record<string, unknown>));
}

export async function getSchoolDocument(
  client: PoolClient,
  accountId: string,
  documentId: string,
): Promise<SchoolDocument> {
  await requireAdmin(client, accountId);
  const rows = await client.query(`SELECT * FROM school_documents WHERE id = $1`, [documentId]);
  if (!rows.rows[0]) throw new TenantAccessError('DOC_NOT_FOUND', 'Document not found');
  return mapRow(rows.rows[0] as Record<string, unknown>);
}

export async function archiveSchoolDocument(
  client: PoolClient,
  accountId: string,
  documentId: string,
): Promise<SchoolDocument> {
  await requireAdmin(client, accountId);
  const existing = await getSchoolDocument(client, accountId, documentId);
  if (existing.lifecycle === 'archived') return existing;
  await client.query(
    `UPDATE school_documents
     SET lifecycle = 'archived', archived_at = now()
     WHERE id = $1`,
    [documentId],
  );
  await audit(
    client,
    accountId,
    'document.archive',
    documentId,
    `Archived ${existing.documentNumber}`,
  );
  return getSchoolDocument(client, accountId, documentId);
}

async function auditDownloadDenied(
  client: PoolClient,
  accountId: string,
  documentId: string,
  reason: string,
): Promise<void> {
  await audit(
    client,
    accountId,
    'document.download_denied',
    documentId,
    `Download denied (${reason})`,
  );
}

/**
 * Download only when accepted + scan clean. Returns bytes + safe headers metadata.
 * Never returns storage_key. Verifies stored content hash before release.
 */
export async function downloadSchoolDocument(
  client: PoolClient,
  accountId: string,
  documentId: string,
): Promise<{
  bytes: Buffer;
  contentType: string;
  filename: string;
  document: SchoolDocument;
  checksumSha256: string;
}> {
  let admin = false;
  try {
    await requireAdmin(client, accountId);
    admin = true;
  } catch {
    admin = false;
  }
  const rows = await client.query(`SELECT * FROM school_documents WHERE id = $1`, [documentId]);
  if (!rows.rows[0]) {
    await auditDownloadDenied(client, accountId, documentId, 'DOC_NOT_FOUND');
    throw new TenantAccessError('DOC_NOT_FOUND', 'Document not found');
  }
  const doc = mapRow(rows.rows[0] as Record<string, unknown>);
  if (doc.lifecycle === 'archived') {
    await auditDownloadDenied(client, accountId, documentId, 'DOC_ARCHIVED');
    throw new TenantAccessError('DOC_ARCHIVED', 'Archived documents are not downloadable');
  }
  if (doc.lifecycle === 'rejected') {
    await auditDownloadDenied(client, accountId, documentId, 'DOC_REJECTED');
    throw new TenantAccessError('DOC_REJECTED', 'Rejected documents are not downloadable');
  }
  if (doc.lifecycle !== 'accepted' || doc.scanStatus !== 'clean') {
    const code = doc.scanStatus === 'unavailable' ? 'DOC_SCANNER_UNAVAILABLE' : 'DOC_NOT_RELEASED';
    await auditDownloadDenied(client, accountId, documentId, code);
    throw new TenantAccessError(
      'DOC_NOT_RELEASED',
      doc.scanStatus === 'unavailable'
        ? 'Malware scanner unavailable; download fails closed'
        : 'Document is still quarantined or not scan-clean',
    );
  }
  if (!admin) {
    const linkedStaff = await staffProfileForAccount(client, accountId);
    if (doc.ownerType === 'staff' && linkedStaff && doc.ownerId === linkedStaff.id) {
      // Own passport photo on About Me.
    } else {
    const share = Boolean((rows.rows[0] as { share_with_families?: boolean }).share_with_families);
    if (!share) {
      await auditDownloadDenied(client, accountId, documentId, 'DOC_ADMIN_REQUIRED');
      throw new TenantAccessError('DOC_ADMIN_REQUIRED', 'School administrator required');
    }
    const { getPortalContext, assertPortalStudentAccess } = await import('./portals.js');
    const ctx = await getPortalContext(client, accountId);
    if (!ctx.guardian && !ctx.student) {
      await auditDownloadDenied(client, accountId, documentId, 'DOC_ADMIN_REQUIRED');
      throw new TenantAccessError('DOC_ADMIN_REQUIRED', 'School administrator required');
    }
    if (doc.ownerType === 'student' && doc.ownerId) {
      try {
        await assertPortalStudentAccess(client, accountId, doc.ownerId);
      } catch (err) {
        await auditDownloadDenied(client, accountId, documentId, 'PORTAL_STUDENT_DENIED');
        throw err;
      }
    }
    }
  }
  const storageKey = String((rows.rows[0] as { storage_key: string }).storage_key);
  const store = getPrivateObjectStore();
  const obj = await store.getObject(storageKey);
  const actualHash = createHash('sha256').update(obj.bytes).digest('hex');
  if (actualHash !== doc.checksumSha256) {
    await auditDownloadDenied(client, accountId, documentId, 'DOC_INTEGRITY_FAILED');
    throw new TenantAccessError(
      'DOC_INTEGRITY_FAILED',
      'Stored content does not match accepted checksum',
    );
  }
  await audit(
    client,
    accountId,
    'document.download',
    documentId,
    `Downloaded ${doc.documentNumber}`,
  );
  return {
    bytes: obj.bytes,
    contentType: doc.detectedMime,
    filename: doc.originalFilename,
    document: doc,
    checksumSha256: doc.checksumSha256,
  };
}

export const DOCUMENT_TEMPLATE_KINDS = ['letterhead', 'report_card', 'transcript'] as const;
export type DocumentTemplateKind = (typeof DOCUMENT_TEMPLATE_KINDS)[number];

export type DocumentTemplate = {
  id: string;
  kind: DocumentTemplateKind;
  name: string;
  headerText: string;
  bodyText: string;
  footerText: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

function mapTemplate(r: Record<string, unknown>): DocumentTemplate {
  return {
    id: String(r.id),
    kind: r.kind as DocumentTemplateKind,
    name: String(r.name),
    headerText: String(r.header_text ?? ''),
    bodyText: String(r.body_text ?? ''),
    footerText: String(r.footer_text ?? ''),
    isActive: Boolean(r.is_active),
    createdAt: new Date(r.created_at as string).toISOString(),
    updatedAt: new Date(r.updated_at as string).toISOString(),
  };
}

export async function listDocumentTemplates(
  client: PoolClient,
  accountId: string,
): Promise<DocumentTemplate[]> {
  await requireAdmin(client, accountId);
  const rows = await client.query(
    `SELECT * FROM document_templates ORDER BY kind ASC, name ASC`,
  );
  return rows.rows.map((r) => mapTemplate(r as Record<string, unknown>));
}

export async function getActiveDocumentTemplate(
  client: PoolClient,
  kind: DocumentTemplateKind,
): Promise<DocumentTemplate | null> {
  const rows = await client.query(
    `SELECT * FROM document_templates WHERE kind = $1 AND is_active = true LIMIT 1`,
    [kind],
  );
  return rows.rows[0] ? mapTemplate(rows.rows[0] as Record<string, unknown>) : null;
}

export async function saveDocumentTemplate(
  client: PoolClient,
  accountId: string,
  input: {
    id?: string;
    kind: string;
    name: string;
    headerText?: string;
    bodyText?: string;
    footerText?: string;
    isActive?: boolean;
  },
): Promise<DocumentTemplate> {
  await requireAdmin(client, accountId);
  const kind = String(input.kind ?? '').trim();
  if (!DOCUMENT_TEMPLATE_KINDS.includes(kind as DocumentTemplateKind)) {
    throw new TenantAccessError('TEMPLATE_KIND_INVALID', 'kind must be letterhead, report_card, or transcript');
  }
  const name = String(input.name ?? '').trim().slice(0, 120);
  if (!name) throw new TenantAccessError('TEMPLATE_NAME_REQUIRED', 'template name is required');
  const headerText = String(input.headerText ?? '').slice(0, 2000);
  const bodyText = String(input.bodyText ?? '').slice(0, 8000);
  const footerText = String(input.footerText ?? '').slice(0, 2000);
  const isActive = input.isActive !== false;
  const existingId = input.id?.trim() || null;

  await client.query('BEGIN');
  try {
    if (isActive) {
      await client.query(
        `UPDATE document_templates SET is_active = false, updated_at = now()
         WHERE kind = $1 AND is_active = true AND ($2::uuid IS NULL OR id <> $2)`,
        [kind, existingId],
      );
    }
    let id = existingId;
    if (id) {
      const found = await client.query(`SELECT id FROM document_templates WHERE id = $1`, [id]);
      if (!found.rows[0]) throw new TenantAccessError('TEMPLATE_NOT_FOUND', 'template not found');
      await client.query(
        `UPDATE document_templates
         SET name = $2, header_text = $3, body_text = $4, footer_text = $5, is_active = $6, updated_at = now()
         WHERE id = $1`,
        [id, name, headerText, bodyText, footerText, isActive],
      );
    } else {
      id = newId();
      await client.query(
        `INSERT INTO document_templates
           (id, kind, name, header_text, body_text, footer_text, is_active, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [id, kind, name, headerText, bodyText, footerText, isActive, accountId],
      );
    }
    await client.query(
      `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
       VALUES ($1,$2,'document.template.save','document_template',$3,$4)`,
      [newId(), accountId, id, `Saved ${kind} template`],
    );
    await client.query('COMMIT');
    const row = await client.query(`SELECT * FROM document_templates WHERE id = $1`, [id]);
    return mapTemplate(row.rows[0] as Record<string, unknown>);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}
