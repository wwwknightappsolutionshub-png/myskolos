import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole, getSchoolProfile } from './school-setup.js';
import { sanitizeEmailHtml } from './html-sanitize.js';
import { uploadSchoolDocument } from './documents.js';
import { getPrivateObjectStore } from './file-storage.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SLUGS = ['home', 'about', 'leadership', 'admissions'] as const;
export type WebsiteSlug = (typeof SLUGS)[number];

function requireUuid(value: string, field: string): string {
  if (!UUID_RE.test(value)) throw new TenantAccessError('VALIDATION_ERROR', `${field} is invalid`);
  return value;
}

function isoTs(v: unknown): string | null {
  if (v == null) return null;
  return new Date(String(v)).toISOString();
}

export function isWebsiteSlug(value: string): value is WebsiteSlug {
  return (SLUGS as readonly string[]).includes(value);
}

export function sanitizeWebsiteHtml(input: string): string {
  return sanitizeEmailHtml(input, 20_000);
}

async function requireAdmin(client: PoolClient, accountId: string): Promise<void> {
  if (!(await accountHasRole(client, accountId, 'school_admin'))) {
    throw new TenantAccessError('WEBSITE_FORBIDDEN', 'school_admin required');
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
     VALUES ($1,$2,$3,'website_page',$4,$5)`,
    [newId(), accountId, action, entityId, summary.slice(0, 240)],
  );
}

function mapAdminPage(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    slug: String(r.slug),
    title: String(r.title),
    draftBody: String(r.draft_body ?? ''),
    publishedBody: r.published_body == null ? null : String(r.published_body),
    publishedTitle: r.published_title == null ? null : String(r.published_title),
    status: String(r.status),
    coverDocumentId: r.cover_document_id ? String(r.cover_document_id) : null,
    updatedAt: isoTs(r.updated_at),
    publishedAt: isoTs(r.published_at),
    canPublish: String(r.status) === 'draft' || String(r.draft_body) !== String(r.published_body ?? ''),
  };
}

export async function listWebsiteAdmin(client: PoolClient, accountId: string) {
  await requireAdmin(client, accountId);
  const pages = await client.query(`SELECT * FROM school_website_pages ORDER BY slug`);
  const seo = await client.query(`SELECT * FROM school_seo_settings WHERE id = 1`);
  const events = await client.query(
    `SELECT e.action, e.created_at, e.page_id, a.display_name
     FROM website_publish_events e
     JOIN school_accounts a ON a.id = e.actor_account_id
     ORDER BY e.created_at DESC
     LIMIT 20`,
  );
  const s = seo.rows[0] as Record<string, unknown> | undefined;
  return {
    pages: pages.rows.map((r) => mapAdminPage(r as Record<string, unknown>)),
    seo: {
      siteTitle: s ? String(s.site_title ?? '') : '',
      siteDescription: s ? String(s.site_description ?? '') : '',
      robotsIndex: Boolean(s?.robots_index),
    },
    events: events.rows.map((e) => ({
      action: String(e.action),
      at: isoTs(e.created_at),
      pageId: String(e.page_id),
      actor: String(e.display_name),
    })),
  };
}

export async function patchWebsitePage(
  client: PoolClient,
  accountId: string,
  pageId: string,
  input: { title: string; body: string },
) {
  await requireAdmin(client, accountId);
  const id = requireUuid(pageId, 'pageId');
  const title = String(input.title ?? '').trim();
  if (title.length < 2 || title.length > 160) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Title is required');
  }
  const draftBody = sanitizeWebsiteHtml(String(input.body ?? ''));
  const cur = await client.query(`SELECT id FROM school_website_pages WHERE id = $1`, [id]);
  if (!cur.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Page not found');
  await client.query(
    `UPDATE school_website_pages
     SET title = $2, draft_body = $3, updated_at = now(), updated_by = $4
     WHERE id = $1`,
    [id, title, draftBody, accountId],
  );
  await audit(client, accountId, 'website.page.patch', id, title);
  return listWebsiteAdmin(client, accountId);
}

export async function publishWebsitePage(client: PoolClient, accountId: string, pageId: string) {
  await requireAdmin(client, accountId);
  const id = requireUuid(pageId, 'pageId');
  await client.query('BEGIN');
  try {
    const cur = await client.query(`SELECT * FROM school_website_pages WHERE id = $1 FOR UPDATE`, [id]);
    if (!cur.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Page not found');
    const title = String(cur.rows[0].title);
    const body = sanitizeWebsiteHtml(String(cur.rows[0].draft_body ?? ''));
    await client.query(
      `UPDATE school_website_pages
       SET published_body = $2, published_title = $3, status = 'published',
           published_at = now(), published_by = $4, updated_at = now(), updated_by = $4
       WHERE id = $1`,
      [id, body, title, accountId],
    );
    await client.query(
      `INSERT INTO website_publish_events (id, page_id, action, actor_account_id)
       VALUES ($1,$2,'publish',$3)`,
      [newId(), id, accountId],
    );
    await audit(client, accountId, 'website.page.publish', id, title);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
  return listWebsiteAdmin(client, accountId);
}

export async function unpublishWebsitePage(client: PoolClient, accountId: string, pageId: string) {
  await requireAdmin(client, accountId);
  const id = requireUuid(pageId, 'pageId');
  await client.query('BEGIN');
  try {
    const cur = await client.query(`SELECT id, status, title FROM school_website_pages WHERE id = $1 FOR UPDATE`, [id]);
    if (!cur.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Page not found');
    if (String(cur.rows[0].status) !== 'published') {
      throw new TenantAccessError('WEBSITE_NOT_PUBLISHED', 'Page is not published');
    }
    await client.query(
      `UPDATE school_website_pages
       SET status = 'draft', updated_at = now(), updated_by = $2
       WHERE id = $1`,
      [id, accountId],
    );
    await client.query(
      `INSERT INTO website_publish_events (id, page_id, action, actor_account_id)
       VALUES ($1,$2,'unpublish',$3)`,
      [newId(), id, accountId],
    );
    await audit(client, accountId, 'website.page.unpublish', id, String(cur.rows[0].title));
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
  return listWebsiteAdmin(client, accountId);
}

export async function patchWebsiteSeo(
  client: PoolClient,
  accountId: string,
  input: { siteTitle: string; siteDescription: string; robotsIndex: boolean },
) {
  await requireAdmin(client, accountId);
  const siteTitle = String(input.siteTitle ?? '').trim().slice(0, 80);
  const siteDescription = String(input.siteDescription ?? '').trim().slice(0, 200);
  await client.query(
    `INSERT INTO school_seo_settings (id, site_title, site_description, robots_index, updated_by, updated_at)
     VALUES (1,$1,$2,$3,$4,now())
     ON CONFLICT (id) DO UPDATE SET
       site_title = EXCLUDED.site_title,
       site_description = EXCLUDED.site_description,
       robots_index = EXCLUDED.robots_index,
       updated_by = EXCLUDED.updated_by,
       updated_at = now()`,
    [siteTitle, siteDescription, Boolean(input.robotsIndex), accountId],
  );
  await audit(client, accountId, 'website.seo.patch', '00000000-0000-4000-8000-000000000001', siteTitle || 'seo');
  return listWebsiteAdmin(client, accountId);
}

export async function attachWebsiteCover(
  client: PoolClient,
  accountId: string,
  tenantId: string,
  pageId: string,
  file: { originalFilename: string; declaredMime: string | undefined; bytes: Buffer },
) {
  await requireAdmin(client, accountId);
  const id = requireUuid(pageId, 'pageId');
  const page = await client.query(`SELECT id, title FROM school_website_pages WHERE id = $1`, [id]);
  if (!page.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Page not found');
  const document = await uploadSchoolDocument(client, accountId, tenantId, {
    title: `Website cover ${String(page.rows[0].title)}`.slice(0, 160),
    category: 'general',
    ownerType: 'school',
    ownerId: null,
    originalFilename: file.originalFilename,
    declaredMime: file.declaredMime,
    bytes: file.bytes,
  });
  if (document.detectedMime !== 'image/jpeg' && document.detectedMime !== 'image/png') {
    throw new TenantAccessError('WEBSITE_COVER_TYPE', 'Cover must be JPEG or PNG');
  }
  if (!document.downloadable) {
    throw new TenantAccessError('DOC_NOT_RELEASED', 'Cover is not scan-clean yet');
  }
  await client.query('BEGIN');
  try {
    await client.query(`DELETE FROM website_assets WHERE page_id = $1 AND kind = 'cover'`, [id]);
    await client.query(
      `INSERT INTO website_assets (id, page_id, document_id, kind, created_by)
       VALUES ($1,$2,$3,'cover',$4)`,
      [newId(), id, document.id, accountId],
    );
    await client.query(
      `UPDATE school_website_pages SET cover_document_id = $2, updated_at = now(), updated_by = $3 WHERE id = $1`,
      [id, document.id, accountId],
    );
    await audit(client, accountId, 'website.cover.attach', id, document.id);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
  return listWebsiteAdmin(client, accountId);
}

export async function getPublicWebsite(client: PoolClient) {
  const profile = await getSchoolProfile(client);
  const seo = await client.query(`SELECT * FROM school_seo_settings WHERE id = 1`);
  const pages = await client.query(
    `SELECT id, slug, published_title, published_body, cover_document_id, published_at
     FROM school_website_pages
     WHERE status = 'published'
     ORDER BY CASE slug WHEN 'home' THEN 0 WHEN 'about' THEN 1 WHEN 'leadership' THEN 2 ELSE 3 END`,
  );
  const s = seo.rows[0] as Record<string, unknown> | undefined;
  return {
    schoolName: profile?.displayName ?? 'School',
    seo: {
      siteTitle: (s ? String(s.site_title ?? '') : '') || (profile?.displayName ?? 'School'),
      siteDescription: s ? String(s.site_description ?? '') : '',
      robotsIndex: Boolean(s?.robots_index),
    },
    nav: pages.rows.map((r) => ({
      slug: String(r.slug),
      title: String(r.published_title ?? 'Page'),
    })),
    pages: pages.rows.map((r) => ({
      slug: String(r.slug),
      title: String(r.published_title ?? 'Page'),
      body: sanitizeWebsiteHtml(String(r.published_body ?? '')),
      hasCover: Boolean(r.cover_document_id),
      publishedAt: isoTs(r.published_at),
    })),
  };
}

export async function getPublicWebsitePage(client: PoolClient, slug: string) {
  if (!isWebsiteSlug(slug)) throw new TenantAccessError('NOT_FOUND', 'Page not found');
  const bundle = await getPublicWebsite(client);
  const page = bundle.pages.find((p) => p.slug === slug);
  if (!page) throw new TenantAccessError('NOT_FOUND', 'Page not found');
  return { ...bundle, page };
}

export async function downloadPublishedWebsiteCover(client: PoolClient, slug: string) {
  if (!isWebsiteSlug(slug)) throw new TenantAccessError('NOT_FOUND', 'Cover not found');
  const page = await client.query(
    `SELECT p.cover_document_id, d.lifecycle, d.scan_status, d.detected_mime, d.original_filename,
            d.checksum_sha256, d.storage_key
     FROM school_website_pages p
     JOIN school_documents d ON d.id = p.cover_document_id
     WHERE p.slug = $1 AND p.status = 'published' AND p.cover_document_id IS NOT NULL`,
    [slug],
  );
  const row = page.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new TenantAccessError('NOT_FOUND', 'Cover not found');
  if (String(row.lifecycle) !== 'accepted' || String(row.scan_status) !== 'clean') {
    throw new TenantAccessError('NOT_FOUND', 'Cover not found');
  }
  const mime = String(row.detected_mime);
  if (mime !== 'image/jpeg' && mime !== 'image/png') {
    throw new TenantAccessError('NOT_FOUND', 'Cover not found');
  }
  const store = getPrivateObjectStore();
  const obj = await store.getObject(String(row.storage_key));
  const actualHash = createHash('sha256').update(obj.bytes).digest('hex');
  if (actualHash !== String(row.checksum_sha256)) {
    throw new TenantAccessError('DOC_INTEGRITY_FAILED', 'Stored content does not match accepted checksum');
  }
  return {
    bytes: obj.bytes,
    contentType: mime,
    filename: String(row.original_filename),
    checksumSha256: String(row.checksum_sha256),
  };
}
