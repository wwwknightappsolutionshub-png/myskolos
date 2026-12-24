import type { Pool } from 'pg';
import { randomBytes } from 'node:crypto';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';

export type SupportTicketStatus =
  | 'open'
  | 'in_progress'
  | 'waiting_school'
  | 'resolved'
  | 'closed';
export type SupportPriority = 'low' | 'normal' | 'high' | 'urgent';
export type SupportContentAudience = 'operator' | 'school_admin' | 'guardian';
export type SupportContentStatus = 'draft' | 'published' | 'archived';

export type PlatformSupportTicket = {
  id: string;
  ticketRef: string;
  tenantId: string | null;
  tenantSlug: string | null;
  tenantDisplayName: string | null;
  subject: string;
  status: SupportTicketStatus;
  priority: SupportPriority;
  category: string;
  createdByKind: 'platform' | 'school';
  createdByPlatformAccountId: string | null;
  createdBySchoolAccountId: string | null;
  assignedPlatformAccountId: string | null;
  lastActivityAt: string;
  createdAt: string;
  updatedAt: string;
  messages?: PlatformSupportTicketMessage[];
};

export type PlatformSupportTicketMessage = {
  id: string;
  ticketId: string;
  authorKind: 'platform' | 'school';
  authorPlatformAccountId: string | null;
  authorSchoolAccountId: string | null;
  body: string;
  createdAt: string;
};

export type PlatformSupportKbArticle = {
  id: string;
  slug: string;
  title: string;
  body: string;
  audience: SupportContentAudience;
  status: SupportContentStatus;
  sortOrder: number;
  updatedByPlatformAccountId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type PlatformSupportFaq = {
  id: string;
  question: string;
  answer: string;
  audience: SupportContentAudience;
  status: SupportContentStatus;
  sortOrder: number;
  updatedByPlatformAccountId: string | null;
  createdAt: string;
  updatedAt: string;
};

async function writeAudit(
  pool: Pool,
  input: {
    actorId: string;
    tenantId?: string | null;
    action: string;
    outcome: string;
    meta?: Record<string, unknown>;
  },
): Promise<void> {
  await pool.query(
    `INSERT INTO audit_events (id, actor_type, actor_id, tenant_id, action, outcome, meta)
     VALUES ($1, 'platform', $2, $3, $4, $5, $6::jsonb)`,
    [
      newId(),
      input.actorId,
      input.tenantId ?? null,
      input.action,
      input.outcome,
      JSON.stringify(input.meta ?? {}),
    ],
  );
}

function ticketRef(): string {
  const year = new Date().getUTCFullYear();
  const suffix = randomBytes(4).toString('hex').toUpperCase();
  return `SUP-${year}-${suffix}`;
}

function mapTicket(row: Record<string, unknown>): PlatformSupportTicket {
  return {
    id: String(row.id),
    ticketRef: String(row.ticket_ref),
    tenantId: row.tenant_id ? String(row.tenant_id) : null,
    tenantSlug: row.tenant_slug ? String(row.tenant_slug) : null,
    tenantDisplayName: row.tenant_display_name ? String(row.tenant_display_name) : null,
    subject: String(row.subject),
    status: String(row.status) as SupportTicketStatus,
    priority: String(row.priority) as SupportPriority,
    category: String(row.category ?? 'general'),
    createdByKind: String(row.created_by_kind) as 'platform' | 'school',
    createdByPlatformAccountId: row.created_by_platform_account_id
      ? String(row.created_by_platform_account_id)
      : null,
    createdBySchoolAccountId: row.created_by_school_account_id
      ? String(row.created_by_school_account_id)
      : null,
    assignedPlatformAccountId: row.assigned_platform_account_id
      ? String(row.assigned_platform_account_id)
      : null,
    lastActivityAt: new Date(row.last_activity_at as string | Date).toISOString(),
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    updatedAt: new Date(row.updated_at as string | Date).toISOString(),
  };
}

function mapMessage(row: Record<string, unknown>): PlatformSupportTicketMessage {
  return {
    id: String(row.id),
    ticketId: String(row.ticket_id),
    authorKind: String(row.author_kind) as 'platform' | 'school',
    authorPlatformAccountId: row.author_platform_account_id
      ? String(row.author_platform_account_id)
      : null,
    authorSchoolAccountId: row.author_school_account_id
      ? String(row.author_school_account_id)
      : null,
    body: String(row.body),
    createdAt: new Date(row.created_at as string | Date).toISOString(),
  };
}

const TICKET_SELECT = `SELECT t.*,
    tn.slug AS tenant_slug,
    tn.display_name AS tenant_display_name
  FROM platform_support_tickets t
  LEFT JOIN tenants tn ON tn.id = t.tenant_id`;

export async function createPlatformSupportTicket(
  pool: Pool,
  input: {
    actorId: string;
    actorKind: 'platform' | 'school';
    tenantId?: string | null;
    subject: string;
    body: string;
    priority?: SupportPriority;
    category?: string;
  },
): Promise<PlatformSupportTicket> {
  const subject = String(input.subject).trim();
  const body = String(input.body).trim();
  if (subject.length < 3) throw new TenantAccessError('VALIDATION_FAILED', 'subject too short');
  if (body.length < 1) throw new TenantAccessError('VALIDATION_FAILED', 'message required');

  let tenantId: string | null = input.tenantId ?? null;
  if (input.actorKind === 'school') {
    if (!tenantId) throw new TenantAccessError('TENANT_REQUIRED', 'tenant required');
  }

  if (tenantId) {
    const t = await pool.query(`SELECT id FROM tenants WHERE id = $1`, [tenantId]);
    if (t.rowCount === 0) throw new TenantAccessError('TENANT_UNKNOWN', 'unknown tenant');
  }

  const priority = input.priority ?? 'normal';
  if (!['low', 'normal', 'high', 'urgent'].includes(priority)) {
    throw new TenantAccessError('VALIDATION_FAILED', 'invalid priority');
  }

  const id = newId();
  const ref = ticketRef();
  const category = String(input.category ?? 'general').trim().slice(0, 64) || 'general';

  await pool.query(
    `INSERT INTO platform_support_tickets (
      id, ticket_ref, tenant_id, subject, status, priority, category,
      created_by_kind,
      created_by_platform_account_id, created_by_school_account_id
    ) VALUES ($1,$2,$3,$4,'open',$5,$6,$7,$8,$9)`,
    [
      id,
      ref,
      tenantId,
      subject,
      priority,
      category,
      input.actorKind,
      input.actorKind === 'platform' ? input.actorId : null,
      input.actorKind === 'school' ? input.actorId : null,
    ],
  );

  await pool.query(
    `INSERT INTO platform_support_ticket_messages (
      id, ticket_id, author_kind, author_platform_account_id, author_school_account_id, body
    ) VALUES ($1,$2,$3,$4,$5,$6)`,
    [
      newId(),
      id,
      input.actorKind,
      input.actorKind === 'platform' ? input.actorId : null,
      input.actorKind === 'school' ? input.actorId : null,
      body,
    ],
  );

  await writeAudit(pool, {
    actorId: input.actorId,
    tenantId,
    action: 'platform_support_ticket_create',
    outcome: 'success',
    meta: { ticketRef: ref, actorKind: input.actorKind },
  });

  return getPlatformSupportTicket(pool, {
    ticketId: id,
    includeMessages: true,
    ...(input.actorKind === 'school' ? { tenantId: tenantId ?? null } : {}),
  });
}

export async function getPlatformSupportTicket(
  pool: Pool,
  input: {
    ticketId?: string;
    ticketRef?: string;
    tenantId?: string | null;
    includeMessages?: boolean;
  },
): Promise<PlatformSupportTicket> {
  const byRef = input.ticketRef?.trim();
  const byId = input.ticketId?.trim();
  if (!byRef && !byId) throw new TenantAccessError('VALIDATION_FAILED', 'ticket id required');

  const params: unknown[] = [byId ?? byRef];
  let where = byId ? 't.id = $1' : 't.ticket_ref = $1';
  if (input.tenantId) {
    params.push(input.tenantId);
    where += ` AND t.tenant_id = $${params.length}`;
  }

  const row = await pool.query(`${TICKET_SELECT} WHERE ${where}`, params);
  if (row.rowCount === 0) throw new TenantAccessError('TICKET_NOT_FOUND', 'ticket not found');

  const ticket = mapTicket(row.rows[0] as Record<string, unknown>);
  if (input.includeMessages) {
    const msgs = await pool.query(
      `SELECT * FROM platform_support_ticket_messages WHERE ticket_id = $1 ORDER BY created_at ASC`,
      [ticket.id],
    );
    ticket.messages = msgs.rows.map((r) => mapMessage(r as Record<string, unknown>));
  }
  return ticket;
}

export async function listPlatformSupportTickets(
  pool: Pool,
  input?: {
    tenantId?: string;
    status?: SupportTicketStatus;
    q?: string;
    limit?: number;
  },
): Promise<PlatformSupportTicket[]> {
  const clauses: string[] = ['1=1'];
  const params: unknown[] = [];

  if (input?.tenantId) {
    params.push(input.tenantId);
    clauses.push(`t.tenant_id = $${params.length}`);
  }
  if (input?.status) {
    params.push(input.status);
    clauses.push(`t.status = $${params.length}`);
  }
  if (input?.q?.trim()) {
    params.push(`%${input.q.trim()}%`);
    clauses.push(`(t.subject ILIKE $${params.length} OR t.ticket_ref ILIKE $${params.length})`);
  }

  const limit = Math.min(Math.max(input?.limit ?? 100, 1), 200);
  params.push(limit);

  const result = await pool.query(
    `${TICKET_SELECT}
     WHERE ${clauses.join(' AND ')}
     ORDER BY t.last_activity_at DESC
     LIMIT $${params.length}`,
    params,
  );
  return result.rows.map((r) => mapTicket(r as Record<string, unknown>));
}

export async function addPlatformSupportTicketMessage(
  pool: Pool,
  input: {
    actorId: string;
    actorKind: 'platform' | 'school';
    ticketId: string;
    body: string;
    tenantScopeId?: string;
  },
): Promise<PlatformSupportTicketMessage> {
  const body = String(input.body).trim();
  if (body.length < 1) throw new TenantAccessError('VALIDATION_FAILED', 'message required');

  const ticket = await getPlatformSupportTicket(pool, {
    ticketId: input.ticketId,
    ...(input.actorKind === 'school' ? { tenantId: input.tenantScopeId ?? null } : {}),
  });

  if (ticket.status === 'closed') {
    throw new TenantAccessError('TICKET_CLOSED', 'ticket is closed');
  }

  const msgId = newId();
  await pool.query(
    `INSERT INTO platform_support_ticket_messages (
      id, ticket_id, author_kind, author_platform_account_id, author_school_account_id, body
    ) VALUES ($1,$2,$3,$4,$5,$6)`,
    [
      msgId,
      ticket.id,
      input.actorKind,
      input.actorKind === 'platform' ? input.actorId : null,
      input.actorKind === 'school' ? input.actorId : null,
      body,
    ],
  );

  let nextStatus = ticket.status;
  if (input.actorKind === 'platform' && ticket.status === 'open') nextStatus = 'in_progress';
  if (input.actorKind === 'school' && ticket.status === 'waiting_school') nextStatus = 'in_progress';

  await pool.query(
    `UPDATE platform_support_tickets
     SET last_activity_at = now(), updated_at = now(), status = $2
     WHERE id = $1`,
    [ticket.id, nextStatus],
  );

  await writeAudit(pool, {
    actorId: input.actorId,
    tenantId: ticket.tenantId,
    action: 'platform_support_ticket_message',
    outcome: 'success',
    meta: { ticketRef: ticket.ticketRef },
  });

  const row = await pool.query(`SELECT * FROM platform_support_ticket_messages WHERE id = $1`, [
    msgId,
  ]);
  return mapMessage(row.rows[0] as Record<string, unknown>);
}

export async function updatePlatformSupportTicketStatus(
  pool: Pool,
  input: {
    actorId: string;
    ticketId: string;
    status: SupportTicketStatus;
    assignedPlatformAccountId?: string | null;
  },
): Promise<PlatformSupportTicket> {
  const allowed: SupportTicketStatus[] = [
    'open',
    'in_progress',
    'waiting_school',
    'resolved',
    'closed',
  ];
  if (!allowed.includes(input.status)) {
    throw new TenantAccessError('VALIDATION_FAILED', 'invalid status');
  }

  const existing = await getPlatformSupportTicket(pool, { ticketId: input.ticketId });
  const assign =
    input.assignedPlatformAccountId === undefined
      ? existing.assignedPlatformAccountId
      : input.assignedPlatformAccountId;

  await pool.query(
    `UPDATE platform_support_tickets
     SET status = $2,
         assigned_platform_account_id = $3,
         last_activity_at = now(),
         updated_at = now()
     WHERE id = $1`,
    [input.ticketId, input.status, assign],
  );

  await writeAudit(pool, {
    actorId: input.actorId,
    tenantId: existing.tenantId,
    action: 'platform_support_ticket_status',
    outcome: 'success',
    meta: { ticketRef: existing.ticketRef, status: input.status },
  });

  return getPlatformSupportTicket(pool, { ticketId: input.ticketId });
}

function mapKb(row: Record<string, unknown>): PlatformSupportKbArticle {
  return {
    id: String(row.id),
    slug: String(row.slug),
    title: String(row.title),
    body: String(row.body),
    audience: String(row.audience) as SupportContentAudience,
    status: String(row.status) as SupportContentStatus,
    sortOrder: Number(row.sort_order),
    updatedByPlatformAccountId: row.updated_by_platform_account_id
      ? String(row.updated_by_platform_account_id)
      : null,
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    updatedAt: new Date(row.updated_at as string | Date).toISOString(),
  };
}

function mapFaq(row: Record<string, unknown>): PlatformSupportFaq {
  return {
    id: String(row.id),
    question: String(row.question),
    answer: String(row.answer),
    audience: String(row.audience) as SupportContentAudience,
    status: String(row.status) as SupportContentStatus,
    sortOrder: Number(row.sort_order),
    updatedByPlatformAccountId: row.updated_by_platform_account_id
      ? String(row.updated_by_platform_account_id)
      : null,
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    updatedAt: new Date(row.updated_at as string | Date).toISOString(),
  };
}

export async function listPlatformSupportKbArticles(
  pool: Pool,
  input?: { audience?: SupportContentAudience; publishedOnly?: boolean },
): Promise<PlatformSupportKbArticle[]> {
  const clauses: string[] = ['1=1'];
  const params: unknown[] = [];
  if (input?.audience) {
    params.push(input.audience);
    clauses.push(`audience = $${params.length}`);
  }
  if (input?.publishedOnly) {
    clauses.push(`status = 'published'`);
  }
  const result = await pool.query(
    `SELECT * FROM platform_support_kb_articles
     WHERE ${clauses.join(' AND ')}
     ORDER BY sort_order ASC, updated_at DESC`,
    params,
  );
  return result.rows.map((r) => mapKb(r as Record<string, unknown>));
}

export async function upsertPlatformSupportKbArticle(
  pool: Pool,
  input: {
    actorId: string;
    id?: string;
    slug: string;
    title: string;
    body: string;
    audience?: SupportContentAudience;
    status?: SupportContentStatus;
    sortOrder?: number;
  },
): Promise<PlatformSupportKbArticle> {
  const slug = String(input.slug).trim().toLowerCase();
  const title = String(input.title).trim();
  const body = String(input.body).trim();
  if (!/^[a-z][a-z0-9-]{2,80}$/.test(slug)) {
    throw new TenantAccessError('VALIDATION_FAILED', 'invalid slug');
  }
  if (title.length < 2) throw new TenantAccessError('VALIDATION_FAILED', 'title required');
  if (body.length < 1) throw new TenantAccessError('VALIDATION_FAILED', 'body required');

  const audience = input.audience ?? 'school_admin';
  const status = input.status ?? 'draft';
  const sortOrder = input.sortOrder ?? 0;

  const id = input.id?.trim() || newId();
  await pool.query(
    `INSERT INTO platform_support_kb_articles (
      id, slug, title, body, audience, status, sort_order, updated_by_platform_account_id
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
    ON CONFLICT (slug) DO UPDATE SET
      title = EXCLUDED.title,
      body = EXCLUDED.body,
      audience = EXCLUDED.audience,
      status = EXCLUDED.status,
      sort_order = EXCLUDED.sort_order,
      updated_by_platform_account_id = EXCLUDED.updated_by_platform_account_id,
      updated_at = now()`,
    [id, slug, title, body, audience, status, sortOrder, input.actorId],
  );

  await writeAudit(pool, {
    actorId: input.actorId,
    action: 'platform_support_kb_upsert',
    outcome: 'success',
    meta: { slug },
  });

  const row = await pool.query(`SELECT * FROM platform_support_kb_articles WHERE slug = $1`, [slug]);
  return mapKb(row.rows[0] as Record<string, unknown>);
}

export async function listPlatformSupportFaqs(
  pool: Pool,
  input?: { audience?: SupportContentAudience; publishedOnly?: boolean },
): Promise<PlatformSupportFaq[]> {
  const clauses: string[] = ['1=1'];
  const params: unknown[] = [];
  if (input?.audience) {
    params.push(input.audience);
    clauses.push(`audience = $${params.length}`);
  }
  if (input?.publishedOnly) {
    clauses.push(`status = 'published'`);
  }
  const result = await pool.query(
    `SELECT * FROM platform_support_faqs
     WHERE ${clauses.join(' AND ')}
     ORDER BY sort_order ASC, updated_at DESC`,
    params,
  );
  return result.rows.map((r) => mapFaq(r as Record<string, unknown>));
}

export async function upsertPlatformSupportFaq(
  pool: Pool,
  input: {
    actorId: string;
    id?: string;
    question: string;
    answer: string;
    audience?: SupportContentAudience;
    status?: SupportContentStatus;
    sortOrder?: number;
  },
): Promise<PlatformSupportFaq> {
  const question = String(input.question).trim();
  const answer = String(input.answer).trim();
  if (question.length < 3) throw new TenantAccessError('VALIDATION_FAILED', 'question too short');
  if (answer.length < 1) throw new TenantAccessError('VALIDATION_FAILED', 'answer required');

  const audience = input.audience ?? 'school_admin';
  const status = input.status ?? 'draft';
  const sortOrder = input.sortOrder ?? 0;
  const id = input.id?.trim() || newId();

  await pool.query(
    `INSERT INTO platform_support_faqs (
      id, question, answer, audience, status, sort_order, updated_by_platform_account_id
    ) VALUES ($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT (id) DO UPDATE SET
      question = EXCLUDED.question,
      answer = EXCLUDED.answer,
      audience = EXCLUDED.audience,
      status = EXCLUDED.status,
      sort_order = EXCLUDED.sort_order,
      updated_by_platform_account_id = EXCLUDED.updated_by_platform_account_id,
      updated_at = now()`,
    [id, question, answer, audience, status, sortOrder, input.actorId],
  );

  await writeAudit(pool, {
    actorId: input.actorId,
    action: 'platform_support_faq_upsert',
    outcome: 'success',
    meta: { faqId: id },
  });

  const row = await pool.query(`SELECT * FROM platform_support_faqs WHERE id = $1`, [id]);
  return mapFaq(row.rows[0] as Record<string, unknown>);
}