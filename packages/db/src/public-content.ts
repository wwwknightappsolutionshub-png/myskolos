import type { Pool } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';

export type PublicDocumentKind = 'privacy' | 'data_processing';

const KINDS = new Set<PublicDocumentKind>(['privacy', 'data_processing']);
const SLOTS = new Set(['primary_logo', 'logo_on_dark', 'logo_on_light', 'imagery']);

export function planModuleDecision(input: {
  assigned: boolean;
  moduleCodes: string[] | null;
  code: string;
}): 'allow' | 'deny' {
  if (!input.assigned || input.moduleCodes == null) return 'allow';
  return input.moduleCodes.includes(input.code) ? 'allow' : 'deny';
}

export async function assertTenantPlanModule(pool: Pool, tenantId: string, moduleCode: string): Promise<void> {
  const row = await pool.query(
    `SELECT e.plan_id
     FROM tenant_entitlements e
     WHERE e.tenant_id = $1 AND e.status = 'active'
     ORDER BY e.starts_at DESC
     LIMIT 1`,
    [tenantId],
  );
  if (!row.rows[0]) return;
  const mods = await pool.query(
    `SELECT module_code FROM platform_plan_modules WHERE plan_id = $1`,
    [row.rows[0].plan_id],
  );
  if (mods.rows.length === 0) return;
  const codes = mods.rows.map((r) => String(r.module_code));
  if (planModuleDecision({ assigned: true, moduleCodes: codes, code: moduleCode }) === 'deny') {
    throw new TenantAccessError(
      'PLAN_MODULE_DISABLED',
      'This school plan does not include that module',
    );
  }
}

function calendarDate(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${value.getFullYear()}-${month}-${day}`;
  }
  const match = String(value).match(/^(\d{4}-\d{2}-\d{2})/);
  return match?.[1] ?? String(value).slice(0, 10);
}

function mapDocument(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    kind: String(row.kind),
    title: String(row.title),
    body: String(row.body),
    status: String(row.status),
    effectiveOn: calendarDate(row.effective_on),
    revision: Number(row.revision),
    updatedAt: new Date(row.updated_at as string | Date).toISOString(),
  };
}

export async function listPublicDocuments(pool: Pool, publishedOnly: boolean) {
  const result = await pool.query(
    `SELECT * FROM platform_public_documents
     ${publishedOnly ? `WHERE status = 'published'` : ''}
     ORDER BY kind`,
  );
  return result.rows.map((r) => mapDocument(r as Record<string, unknown>));
}

export async function savePublicDocument(
  pool: Pool,
  input: {
    actorId: string;
    kind: string;
    title: string;
    body: string;
    status: 'draft' | 'published';
    effectiveOn?: string | null;
  },
) {
  if (!KINDS.has(input.kind as PublicDocumentKind)) {
    throw new TenantAccessError('DOCUMENT_INVALID', 'Document kind must be privacy or data_processing');
  }
  const title = input.title.trim();
  const body = input.body.trim();
  if (title.length < 2) throw new TenantAccessError('DOCUMENT_INVALID', 'Title is required');
  if (input.status === 'published' && body.length < 40) {
    throw new TenantAccessError('DOCUMENT_INVALID', 'Published text must be the saved notice, not an empty page');
  }
  const current = await pool.query(`SELECT * FROM platform_public_documents WHERE kind = $1`, [input.kind]);
  const revision = current.rows[0] ? Number(current.rows[0].revision) + 1 : 1;
  const id = current.rows[0] ? String(current.rows[0].id) : newId();
  await pool.query(
    `INSERT INTO platform_public_documents
       (id, kind, title, body, status, effective_on, revision, updated_by, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now())
     ON CONFLICT (kind) DO UPDATE SET
       title = EXCLUDED.title,
       body = EXCLUDED.body,
       status = EXCLUDED.status,
       effective_on = EXCLUDED.effective_on,
       revision = EXCLUDED.revision,
       updated_by = EXCLUDED.updated_by,
       updated_at = now()`,
    [id, input.kind, title, body, input.status, input.effectiveOn || null, revision, input.actorId],
  );
  await pool.query(
    `INSERT INTO platform_public_document_revisions
       (id, document_id, revision, title, body, status, effective_on, actor_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [newId(), id, revision, title, body, input.status, input.effectiveOn || null, input.actorId],
  );
  const saved = await pool.query(`SELECT * FROM platform_public_documents WHERE kind = $1`, [input.kind]);
  return mapDocument(saved.rows[0] as Record<string, unknown>);
}

export async function listTestimonials(pool: Pool, publishedOnly: boolean) {
  const result = await pool.query(
    `SELECT * FROM platform_testimonials
     ${publishedOnly ? `WHERE status = 'published'` : ''}
     ORDER BY sort_order, created_at`,
  );
  return result.rows.map((r) => ({
    id: String(r.id),
    quote: String(r.quote),
    attribution: String(r.attribution),
    roleLabel: String(r.role_label),
    sortOrder: Number(r.sort_order),
    status: String(r.status),
    altText: String(r.alt_text),
  }));
}

export async function saveTestimonial(
  pool: Pool,
  input: {
    actorId: string;
    id?: string;
    quote: string;
    attribution: string;
    roleLabel?: string;
    sortOrder?: number;
    status: 'draft' | 'published';
    altText?: string;
  },
) {
  const quote = input.quote.trim();
  const attribution = input.attribution.trim();
  if (quote.length < 8 || attribution.length < 2) {
    throw new TenantAccessError('TESTIMONIAL_INVALID', 'A testimonial needs a quote and a real attribution');
  }
  const id = input.id ?? newId();
  await pool.query(
    `INSERT INTO platform_testimonials
       (id, quote, attribution, role_label, sort_order, status, alt_text, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,now())
     ON CONFLICT (id) DO UPDATE SET
       quote = EXCLUDED.quote,
       attribution = EXCLUDED.attribution,
       role_label = EXCLUDED.role_label,
       sort_order = EXCLUDED.sort_order,
       status = EXCLUDED.status,
       alt_text = EXCLUDED.alt_text,
       updated_at = now()`,
    [
      id,
      quote,
      attribution,
      String(input.roleLabel ?? ''),
      Number(input.sortOrder ?? 0),
      input.status,
      String(input.altText ?? ''),
    ],
  );
  await pool.query(
    `INSERT INTO audit_events (id, actor_type, actor_id, action, outcome, meta)
     VALUES ($1, 'platform', $2, 'platform.testimonial.save', 'ok', $3::jsonb)`,
    [newId(), input.actorId, JSON.stringify({ id, status: input.status })],
  );
  const rows = await listTestimonials(pool, false);
  return rows.find((row) => row.id === id)!;
}

export async function listBrandAssets(pool: Pool, publishedOnly: boolean) {
  const result = await pool.query(
    `SELECT * FROM platform_brand_assets
     ${publishedOnly ? `WHERE status = 'published' AND media_path <> ''` : ''}
     ORDER BY slot`,
  );
  return result.rows.map((r) => ({
    id: String(r.id),
    slot: String(r.slot),
    altText: String(r.alt_text),
    mediaPath: String(r.media_path),
    status: String(r.status),
  }));
}

export async function saveBrandAsset(
  pool: Pool,
  input: {
    actorId: string;
    slot: string;
    altText: string;
    mediaPath: string;
    status: 'draft' | 'published';
  },
) {
  if (!SLOTS.has(input.slot)) throw new TenantAccessError('BRAND_INVALID', 'Unknown brand slot');
  const path = input.mediaPath.trim();
  if (input.status === 'published' && !path.startsWith('/')) {
    throw new TenantAccessError('BRAND_INVALID', 'A published asset needs a site path');
  }
  if (/^https?:/i.test(path)) {
    throw new TenantAccessError('BRAND_INVALID', 'Brand files stay on this site. Do not paste an external image URL');
  }
  const id = newId();
  await pool.query(
    `INSERT INTO platform_brand_assets (id, slot, alt_text, media_path, status, updated_at)
     VALUES ($1,$2,$3,$4,$5,now())
     ON CONFLICT (slot) DO UPDATE SET
       alt_text = EXCLUDED.alt_text,
       media_path = EXCLUDED.media_path,
       status = EXCLUDED.status,
       updated_at = now()`,
    [id, input.slot, input.altText.trim(), path, input.status],
  );
  const rows = await listBrandAssets(pool, false);
  return rows.find((row) => row.slot === input.slot)!;
}

export async function listPublishedPlans(pool: Pool) {
  const plans = await pool.query(
    `SELECT id, code, name, description, monthly_price_minor, annual_price_minor, currency,
            tax_label, tax_rate_bps, tax_note
     FROM platform_plans
     WHERE publication_status = 'published' AND active = true
     ORDER BY code`,
  );
  const mods = await pool.query(
    `SELECT plan_id, module_code FROM platform_plan_modules`,
  );
  return plans.rows.map((row) => ({
    code: String(row.code),
    name: String(row.name),
    description: String(row.description),
    monthlyPriceMinor: Number(row.monthly_price_minor),
    annualPriceMinor: Number(row.annual_price_minor),
    currency: String(row.currency),
    taxLabel: String(row.tax_label),
    taxRateBps: row.tax_rate_bps == null ? null : Number(row.tax_rate_bps),
    taxNote: String(row.tax_note),
    illustrative: true,
    modules: mods.rows
      .filter((m) => String(m.plan_id) === String(row.id))
      .map((m) => String(m.module_code)),
  }));
}
