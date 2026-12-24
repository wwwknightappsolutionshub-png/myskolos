import type { Pool, PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';

type ControlClient = Pool | PoolClient;

export type MarketingLeadRecord = {
  id: string;
  emailNormalized: string;
  name: string;
  organisation: string;
  message: string;
  ipHash: string;
  createdAt: string;
  updatedAt: string;
  lastInquiryAt: string;
  welcomeEmailLastSentAt: string | null;
};

/**
 * Canonical marketing email: lowercase, trim, reject plus-addressing and non-ASCII local parts.
 */
export function canonicalMarketingEmail(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.length > 254) return null;
  const at = trimmed.lastIndexOf('@');
  if (at <= 0 || at === trimmed.length - 1) return null;
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(domain)) return null;
  if (!/^[a-z0-9._-]+$/.test(local)) return null;
  if (local.includes('+')) return null;
  if (local.startsWith('.') || local.endsWith('.')) return null;
  return `${local}@${domain}`;
}

/** ASCII-only visible text for marketing form fields (strips other scripts/symbols). */
export function sanitizeMarketingTextField(
  raw: string,
  opts: { min: number; max: number },
): string | null {
  const folded = raw.normalize('NFKC');
  const cleaned = folded
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length < opts.min || cleaned.length > opts.max) return null;
  if (/[<>]/.test(cleaned)) return null;
  return cleaned;
}

export type UpsertMarketingLeadResult = {
  lead: MarketingLeadRecord;
  created: boolean;
};

export async function upsertMarketingLead(
  client: ControlClient,
  input: {
    email: string;
    name: string;
    organisation: string;
    message: string;
    ipHash: string;
  },
): Promise<UpsertMarketingLeadResult> {
  const emailNormalized = canonicalMarketingEmail(input.email);
  if (!emailNormalized) {
    throw new TenantAccessError('MARKETING_LEAD_INVALID_EMAIL', 'Invalid email address');
  }
  const name = sanitizeMarketingTextField(input.name, { min: 2, max: 120 });
  const organisation = sanitizeMarketingTextField(input.organisation, { min: 2, max: 160 });
  const message = sanitizeMarketingTextField(input.message, { min: 10, max: 2000 });
  if (!name || !organisation || !message) {
    throw new TenantAccessError('MARKETING_LEAD_INVALID_INPUT', 'Invalid inquiry fields');
  }

  const existing = await client.query(
    `SELECT id FROM platform_marketing_leads WHERE email_normalized = $1`,
    [emailNormalized],
  );

  if (existing.rowCount) {
    const updated = await client.query<{
      id: string;
      email_normalized: string;
      name: string;
      organisation: string;
      message: string;
      ip_hash: string;
      created_at: Date;
      updated_at: Date;
      last_inquiry_at: Date;
      welcome_email_last_sent_at: Date | null;
    }>(
      `UPDATE platform_marketing_leads
       SET name = $2, organisation = $3, message = $4, ip_hash = $5,
           updated_at = now(), last_inquiry_at = now()
       WHERE email_normalized = $1
       RETURNING *`,
      [emailNormalized, name, organisation, message, input.ipHash.slice(0, 64)],
    );
    return { lead: mapLead(updated.rows[0]!), created: false };
  }

  const id = newId();
  const inserted = await client.query<{
    id: string;
    email_normalized: string;
    name: string;
    organisation: string;
    message: string;
    ip_hash: string;
    created_at: Date;
    updated_at: Date;
    last_inquiry_at: Date;
    welcome_email_last_sent_at: Date | null;
  }>(
    `INSERT INTO platform_marketing_leads
       (id, email_normalized, name, organisation, message, ip_hash)
     VALUES ($1,$2,$3,$4,$5,$6)
     RETURNING *`,
    [id, emailNormalized, name, organisation, message, input.ipHash.slice(0, 64)],
  );
  return { lead: mapLead(inserted.rows[0]!), created: true };
}

function mapLead(row: {
  id: string;
  email_normalized: string;
  name: string;
  organisation: string;
  message: string;
  ip_hash: string;
  created_at: Date;
  updated_at: Date;
  last_inquiry_at: Date;
  welcome_email_last_sent_at: Date | null;
}): MarketingLeadRecord {
  return {
    id: row.id,
    emailNormalized: row.email_normalized,
    name: row.name,
    organisation: row.organisation,
    message: row.message,
    ipHash: row.ip_hash,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    lastInquiryAt: row.last_inquiry_at.toISOString(),
    welcomeEmailLastSentAt: row.welcome_email_last_sent_at?.toISOString() ?? null,
  };
}

export async function listMarketingLeads(
  client: ControlClient,
  opts: { limit?: number; offset?: number } = {},
): Promise<{ leads: MarketingLeadRecord[]; total: number }> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const offset = Math.max(opts.offset ?? 0, 0);
  const count = await client.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM platform_marketing_leads`,
  );
  const total = Number(count.rows[0]?.count ?? 0);
  const rows = await client.query<{
    id: string;
    email_normalized: string;
    name: string;
    organisation: string;
    message: string;
    ip_hash: string;
    created_at: Date;
    updated_at: Date;
    last_inquiry_at: Date;
    welcome_email_last_sent_at: Date | null;
  }>(
    `SELECT * FROM platform_marketing_leads
     ORDER BY last_inquiry_at DESC
     LIMIT $1 OFFSET $2`,
    [limit, offset],
  );
  return { leads: rows.rows.map(mapLead), total };
}

/**
 * Atomically reserve a welcome send slot (rolling 24h). Claim before SMTP so repeat
 * submissions cannot spam welcomes when mail is slow or failing.
 */
export async function claimMarketingLeadWelcomeSendSlot(
  client: ControlClient,
  emailNormalized: string,
): Promise<{ leadId: string; claimedAt: Date } | null> {
  const row = await client.query<{ id: string; welcome_email_last_sent_at: Date }>(
    `UPDATE platform_marketing_leads
     SET welcome_email_last_sent_at = now(), updated_at = now()
     WHERE email_normalized = $1
       AND (
         welcome_email_last_sent_at IS NULL
         OR welcome_email_last_sent_at < now() - interval '24 hours'
       )
     RETURNING id, welcome_email_last_sent_at`,
    [emailNormalized],
  );
  if (!row.rowCount) return null;
  return {
    leadId: row.rows[0]!.id,
    claimedAt: row.rows[0]!.welcome_email_last_sent_at,
  };
}

export async function markMarketingLeadWelcomeSent(
  client: ControlClient,
  leadId: string,
): Promise<void> {
  await client.query(
    `UPDATE platform_marketing_leads SET welcome_email_last_sent_at = now(), updated_at = now() WHERE id = $1`,
    [leadId],
  );
}

export async function marketingLeadWelcomeSentWithin24h(
  client: ControlClient,
  emailNormalized: string,
): Promise<boolean> {
  const row = await client.query(
    `SELECT 1 FROM platform_marketing_leads
     WHERE email_normalized = $1
       AND welcome_email_last_sent_at IS NOT NULL
       AND welcome_email_last_sent_at > now() - interval '24 hours'
     LIMIT 1`,
    [emailNormalized],
  );
  return Boolean(row.rowCount);
}

/** Audit/idempotency key for a single claimed welcome send (paired with DB slot claim). */
export function marketingLeadWelcomeReceiptKey(
  emailNormalized: string,
  claimedAtMs: number,
): string {
  return `marketing_lead_welcome:${emailNormalized}:${claimedAtMs}`;
}