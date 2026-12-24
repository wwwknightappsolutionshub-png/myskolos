/**
 * Control-plane branded email templates (system + custom).
 * Rendered HTML is wrapped in a MySkolOS brand shell before dispatch.
 */
import type { Pool, PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { htmlToPlainText, sanitizeEmailHtml } from './html-sanitize.js';
import { newId } from './migrate.js';

type ControlClient = Pool | PoolClient;

export type PlatformEmailSystemKey =
  | 'new_tenant_registration'
  | 'incomplete_onboarding'
  | 'trial_period_ending'
  | 'successful_onboarded'
  | 'marketing_lead_welcome';

export type PlatformEmailTemplate = {
  id: string;
  slug: string;
  systemKey: PlatformEmailSystemKey | null;
  name: string;
  description: string;
  subject: string;
  preheader: string;
  heading: string;
  bodyHtml: string;
  ctaLabel: string;
  ctaUrl: string;
  footerHtml: string;
  isSystem: boolean;
  updatedAt: string;
  updatedByPlatformAccountId: string | null;
};

export type PlatformEmailTemplateInput = {
  name: string;
  description?: string | undefined;
  subject: string;
  preheader?: string | undefined;
  heading?: string | undefined;
  bodyHtml?: string | undefined;
  ctaLabel?: string | undefined;
  ctaUrl?: string | undefined;
  footerHtml?: string | undefined;
  slug?: string | undefined;
};

function mapRow(row: Record<string, unknown>): PlatformEmailTemplate {
  return {
    id: String(row.id),
    slug: String(row.slug),
    systemKey: row.system_key == null ? null : (String(row.system_key) as PlatformEmailSystemKey),
    name: String(row.name),
    description: String(row.description ?? ''),
    subject: String(row.subject),
    preheader: String(row.preheader ?? ''),
    heading: String(row.heading ?? ''),
    bodyHtml: String(row.body_html ?? ''),
    ctaLabel: String(row.cta_label ?? ''),
    ctaUrl: String(row.cta_url ?? ''),
    footerHtml: String(row.footer_html ?? ''),
    isSystem: Boolean(row.is_system),
    updatedAt: String(row.updated_at),
    updatedByPlatformAccountId:
      row.updated_by_platform_account_id == null
        ? null
        : String(row.updated_by_platform_account_id),
  };
}

function slugify(input: string): string {
  const s = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return s || `template-${newId().slice(0, 8)}`;
}

export function applyMergeFields(text: string, vars: Record<string, string>): string {
  return String(text ?? '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key: string) => {
    return vars[key] ?? '';
  });
}

/** Fixed brand chrome around template sections. */
export function wrapBrandEmailShell(input: {
  preheader: string;
  heading: string;
  bodyHtml: string;
  ctaLabel: string;
  ctaUrl: string;
  footerHtml: string;
}): string {
  const cta =
    input.ctaLabel && input.ctaUrl
      ? `<p style="margin:24px 0"><a href="${input.ctaUrl.replace(/"/g, '&quot;')}" style="display:inline-block;background:#004E89;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:4px;font-weight:600">${input.ctaLabel}</a></p>`
      : '';
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/></head>
<body style="margin:0;padding:0;background:#F4F7FA;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#00203F">
<span style="display:none!important;visibility:hidden;opacity:0;color:transparent;height:0;width:0;overflow:hidden">${input.preheader}</span>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F4F7FA;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:8px;overflow:hidden">
<tr><td style="background:#00203F;padding:20px 24px;color:#ffffff;font-size:18px;font-weight:700">MySkolOS</td></tr>
<tr><td style="height:4px;background:#007EA7"></td></tr>
<tr><td style="padding:28px 24px">
${input.heading ? `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#00203F">${input.heading}</h1>` : ''}
<div style="font-size:15px;line-height:1.55;color:#00203F">${input.bodyHtml}</div>
${cta}
<div style="margin-top:28px;padding-top:16px;border-top:1px solid #D9E2EC;font-size:12px;line-height:1.45;color:#4A5568">${input.footerHtml}</div>
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}

export type RenderedEmail = {
  subject: string;
  text: string;
  html: string;
};

export function renderPlatformEmailTemplate(
  template: PlatformEmailTemplate,
  vars: Record<string, string>,
): RenderedEmail {
  const subject = applyMergeFields(template.subject, vars);
  const preheader = applyMergeFields(template.preheader, vars);
  const heading = applyMergeFields(template.heading, vars);
  const bodyHtml = sanitizeEmailHtml(applyMergeFields(template.bodyHtml, vars));
  const ctaLabel = applyMergeFields(template.ctaLabel, vars);
  const ctaUrl = applyMergeFields(template.ctaUrl, vars);
  const footerHtml = sanitizeEmailHtml(applyMergeFields(template.footerHtml, vars));
  const html = wrapBrandEmailShell({
    preheader,
    heading,
    bodyHtml,
    ctaLabel,
    ctaUrl,
    footerHtml,
  });
  const textParts = [
    heading,
    htmlToPlainText(bodyHtml),
    ctaLabel && ctaUrl ? `${ctaLabel}: ${ctaUrl}` : '',
    htmlToPlainText(footerHtml),
  ].filter(Boolean);
  return { subject, text: textParts.join('\n\n'), html };
}

export async function listPlatformEmailTemplates(
  client: ControlClient,
): Promise<PlatformEmailTemplate[]> {
  const result = await client.query(
    `SELECT * FROM platform_email_templates ORDER BY is_system DESC, name ASC`,
  );
  return result.rows.map((r) => mapRow(r as Record<string, unknown>));
}

export async function getPlatformEmailTemplate(
  client: ControlClient,
  id: string,
): Promise<PlatformEmailTemplate | null> {
  const result = await client.query(`SELECT * FROM platform_email_templates WHERE id = $1`, [id]);
  const row = result.rows[0];
  return row ? mapRow(row as Record<string, unknown>) : null;
}

export async function getPlatformEmailTemplateBySystemKey(
  client: ControlClient,
  systemKey: PlatformEmailSystemKey,
): Promise<PlatformEmailTemplate | null> {
  const result = await client.query(
    `SELECT * FROM platform_email_templates WHERE system_key = $1`,
    [systemKey],
  );
  const row = result.rows[0];
  return row ? mapRow(row as Record<string, unknown>) : null;
}

export async function createPlatformEmailTemplate(
  client: ControlClient,
  input: PlatformEmailTemplateInput & { actorAccountId: string },
): Promise<PlatformEmailTemplate> {
  const name = String(input.name ?? '').trim();
  const subject = String(input.subject ?? '').trim();
  if (!name) throw new TenantAccessError('EMAIL_TEMPLATE_INVALID', 'Name is required');
  if (!subject) throw new TenantAccessError('EMAIL_TEMPLATE_INVALID', 'Subject is required');
  const slug = slugify(input.slug?.trim() || name);
  const id = newId();
  try {
    await client.query(
      `INSERT INTO platform_email_templates (
         id, slug, system_key, name, description, subject, preheader, heading,
         body_html, cta_label, cta_url, footer_html, is_system, updated_by_platform_account_id
       ) VALUES ($1,$2,NULL,$3,$4,$5,$6,$7,$8,$9,$10,$11,false,$12)`,
      [
        id,
        slug,
        name,
        String(input.description ?? '').trim(),
        subject,
        String(input.preheader ?? '').trim(),
        String(input.heading ?? '').trim(),
        sanitizeEmailHtml(String(input.bodyHtml ?? '')),
        String(input.ctaLabel ?? '').trim(),
        String(input.ctaUrl ?? '').trim(),
        sanitizeEmailHtml(String(input.footerHtml ?? '')),
        input.actorAccountId,
      ],
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('platform_email_templates_slug_uidx') || msg.includes('duplicate')) {
      throw new TenantAccessError('EMAIL_TEMPLATE_SLUG_TAKEN', 'Slug already in use');
    }
    throw err;
  }
  const created = await getPlatformEmailTemplate(client, id);
  if (!created) throw new TenantAccessError('EMAIL_TEMPLATE_INVALID', 'Create failed');
  return created;
}

export async function updatePlatformEmailTemplate(
  client: ControlClient,
  id: string,
  input: PlatformEmailTemplateInput & { actorAccountId: string },
): Promise<PlatformEmailTemplate> {
  const existing = await getPlatformEmailTemplate(client, id);
  if (!existing) throw new TenantAccessError('EMAIL_TEMPLATE_NOT_FOUND', 'Template not found');

  const name = String(input.name ?? existing.name).trim();
  const subject = String(input.subject ?? existing.subject).trim();
  if (!name) throw new TenantAccessError('EMAIL_TEMPLATE_INVALID', 'Name is required');
  if (!subject) throw new TenantAccessError('EMAIL_TEMPLATE_INVALID', 'Subject is required');

  await client.query(
    `UPDATE platform_email_templates SET
       name = $2,
       description = $3,
       subject = $4,
       preheader = $5,
       heading = $6,
       body_html = $7,
       cta_label = $8,
       cta_url = $9,
       footer_html = $10,
       updated_at = now(),
       updated_by_platform_account_id = $11
     WHERE id = $1`,
    [
      id,
      name,
      String(input.description ?? existing.description).trim(),
      subject,
      String(input.preheader ?? existing.preheader).trim(),
      String(input.heading ?? existing.heading).trim(),
      sanitizeEmailHtml(String(input.bodyHtml ?? existing.bodyHtml)),
      String(input.ctaLabel ?? existing.ctaLabel).trim(),
      String(input.ctaUrl ?? existing.ctaUrl).trim(),
      sanitizeEmailHtml(String(input.footerHtml ?? existing.footerHtml)),
      input.actorAccountId,
    ],
  );
  const updated = await getPlatformEmailTemplate(client, id);
  if (!updated) throw new TenantAccessError('EMAIL_TEMPLATE_NOT_FOUND', 'Template not found');
  return updated;
}

export async function deletePlatformEmailTemplate(
  client: ControlClient,
  id: string,
): Promise<void> {
  const existing = await getPlatformEmailTemplate(client, id);
  if (!existing) throw new TenantAccessError('EMAIL_TEMPLATE_NOT_FOUND', 'Template not found');
  if (existing.isSystem) {
    throw new TenantAccessError('EMAIL_TEMPLATE_SYSTEM', 'System templates cannot be deleted');
  }
  await client.query(`DELETE FROM platform_email_templates WHERE id = $1`, [id]);
}

export async function recordTemplateSendReceipt(
  client: ControlClient,
  input: {
    systemKey: PlatformEmailSystemKey;
    tenantId?: string | null;
    recipientEmail: string;
    purpose: string;
    receiptKey: string;
  },
): Promise<'inserted' | 'duplicate'> {
  try {
    await client.query(
      `INSERT INTO platform_email_template_sends
         (id, template_system_key, tenant_id, recipient_email, purpose, receipt_key)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [
        newId(),
        input.systemKey,
        input.tenantId ?? null,
        input.recipientEmail,
        input.purpose,
        input.receiptKey,
      ],
    );
    return 'inserted';
  } catch {
    return 'duplicate';
  }
}

export async function hasTemplateSendReceipt(
  client: ControlClient,
  receiptKey: string,
): Promise<boolean> {
  const row = await client.query(
    `SELECT 1 FROM platform_email_template_sends WHERE receipt_key = $1 LIMIT 1`,
    [receiptKey],
  );
  return Boolean(row.rowCount);
}

export function sampleMergeVars(): Record<string, string> {
  // Lazy import would pull contracts into db tests — keep preview default explicit.
  const supportUrl =
    typeof process.env.MAILBOX_SUPPORT === 'string' && process.env.MAILBOX_SUPPORT.includes('@')
      ? `mailto:${process.env.MAILBOX_SUPPORT.trim()}`
      : 'mailto:support@myskolos.com';
  return {
    schoolName: 'Demo Academy',
    ownerName: 'Alex Owner',
    activateUrl: 'https://demo.lab.localhost/login/activate?token=preview',
    setupUrl: 'https://demo.lab.localhost/app/setup',
    homeUrl: 'https://demo.lab.localhost/app',
    supportUrl,
    incompleteStages: 'School profile, Academic year',
    trialEndsOn: '2026-11-30',
  };
}

export function toPublicEmailTemplate(t: PlatformEmailTemplate) {
  return {
    id: t.id,
    slug: t.slug,
    systemKey: t.systemKey,
    name: t.name,
    description: t.description,
    subject: t.subject,
    preheader: t.preheader,
    heading: t.heading,
    bodyHtml: t.bodyHtml,
    ctaLabel: t.ctaLabel,
    ctaUrl: t.ctaUrl,
    footerHtml: t.footerHtml,
    isSystem: t.isSystem,
    updatedAt: t.updatedAt,
  };
}
