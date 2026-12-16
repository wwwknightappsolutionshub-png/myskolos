import type { Pool } from 'pg';
import { boundedInt } from './bounded-int.js';
import { csvCell } from './csv-safe.js';

export const ACTION_QUEUE_KINDS = [
  'incident',
  'ticket',
  'grant',
  'break_glass_review',
  'tenant_gate',
] as const;

export type PlatformActionKind = (typeof ACTION_QUEUE_KINDS)[number];
export type PlatformActionSeverity = 'critical' | 'high' | 'medium' | 'low';

export type PlatformActionItem = {
  id: string;
  kind: PlatformActionKind;
  severity: PlatformActionSeverity;
  title: string;
  status: string;
  owner: string | null;
  openedAt: string;
  href: string;
};

export type PlatformActionQueue = {
  generatedAt: string;
  scopeNote: string;
  counts: Record<PlatformActionKind, number>;
  items: PlatformActionItem[];
};

const SEVERITY_RANK: Record<PlatformActionSeverity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

const TENANT_GATE_STATES = [
  'FAILED_RETRYABLE',
  'FAILED_TERMINAL',
  'SUSPENDING',
  'OFFBOARDING',
  'DELETION_PENDING',
] as const;

function ticketSeverity(priority: string): PlatformActionSeverity {
  if (priority === 'urgent') return 'critical';
  if (priority === 'high') return 'high';
  if (priority === 'low') return 'low';
  return 'medium';
}

function tenantGateSeverity(state: string): PlatformActionSeverity {
  if (state === 'FAILED_TERMINAL' || state === 'DELETION_PENDING') return 'critical';
  if (state === 'FAILED_RETRYABLE') return 'high';
  return 'medium';
}

function iso(value: string | Date): string {
  return new Date(value).toISOString();
}

/**
 * Outstanding platform work from live control-plane rows.
 * Not a second task product and not school pupil/finance records.
 */
export async function getPlatformActionQueue(
  pool: Pool,
  opts: { limit?: number } = {},
): Promise<PlatformActionQueue> {
  const limit = boundedInt(opts.limit, 100, 1, 200);

  const [incidents, tickets, grants, reviews, gates] = await Promise.all([
    pool.query(
      `SELECT id, title, severity, status, owner_label, opened_at
       FROM platform_incidents
       WHERE status <> 'closed'
       ORDER BY opened_at DESC
       LIMIT 50`,
    ),
    pool.query(
      `SELECT t.id, t.subject, t.status, t.priority, t.created_at, a.email_normalized AS owner_email
       FROM platform_support_tickets t
       LEFT JOIN platform_accounts a ON a.id = t.assigned_platform_account_id
       WHERE t.status IN ('open', 'in_progress', 'waiting_school')
       ORDER BY t.last_activity_at DESC
       LIMIT 50`,
    ),
    pool.query(
      `SELECT g.id, g.purpose, g.status, g.created_at, a.email_normalized AS owner_email
       FROM support_grants g
       JOIN platform_accounts a ON a.id = g.requester_platform_account_id
       WHERE g.status = 'pending'
       ORDER BY g.created_at DESC
       LIMIT 50`,
    ),
    pool.query(
      `SELECT g.id, g.purpose, g.created_at, a.email_normalized AS owner_email
       FROM support_grants g
       JOIN platform_accounts a ON a.id = g.requester_platform_account_id
       WHERE g.break_glass = true
         AND NOT EXISTS (
           SELECT 1 FROM audit_events e
           WHERE e.action = 'support_grant.break_glass_retrospective_reviewed'
             AND e.meta->>'grantId' = g.id::text
             AND e.outcome = 'ok'
         )
       ORDER BY g.created_at ASC
       LIMIT 50`,
    ),
    pool.query(
      `SELECT id, slug, display_name, lifecycle_state, updated_at
       FROM tenants
       WHERE lifecycle_state = ANY($1::text[])
       ORDER BY updated_at DESC
       LIMIT 50`,
      [TENANT_GATE_STATES],
    ),
  ]);

  const items: PlatformActionItem[] = [];

  for (const row of incidents.rows) {
    const severity = String(row.severity);
    items.push({
      id: String(row.id),
      kind: 'incident',
      severity: severity === 'critical' || severity === 'high' || severity === 'low' ? severity : 'medium',
      title: String(row.title),
      status: String(row.status),
      owner: String(row.owner_label || '') || null,
      openedAt: iso(row.opened_at as string | Date),
      href: '/platform/operations',
    });
  }
  for (const row of tickets.rows) {
    items.push({
      id: String(row.id),
      kind: 'ticket',
      severity: ticketSeverity(String(row.priority)),
      title: String(row.subject),
      status: String(row.status),
      owner: row.owner_email ? String(row.owner_email) : null,
      openedAt: iso(row.created_at as string | Date),
      href: '/platform/support',
    });
  }
  for (const row of grants.rows) {
    items.push({
      id: String(row.id),
      kind: 'grant',
      severity: 'high',
      title: String(row.purpose),
      status: String(row.status),
      owner: String(row.owner_email),
      openedAt: iso(row.created_at as string | Date),
      href: '/platform/support-grants',
    });
  }
  for (const row of reviews.rows) {
    items.push({
      id: String(row.id),
      kind: 'break_glass_review',
      severity: 'critical',
      title: `Break-glass review: ${String(row.purpose)}`,
      status: 'awaiting_review',
      owner: String(row.owner_email),
      openedAt: iso(row.created_at as string | Date),
      href: '/platform/support-grants',
    });
  }
  for (const row of gates.rows) {
    const state = String(row.lifecycle_state);
    items.push({
      id: String(row.id),
      kind: 'tenant_gate',
      severity: tenantGateSeverity(state),
      title: `${String(row.display_name)} (${String(row.slug)})`,
      status: state,
      owner: null,
      openedAt: iso(row.updated_at as string | Date),
      href: '/platform/schools',
    });
  }

  items.sort((a, b) => {
    const rank = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (rank !== 0) return rank;
    return b.openedAt.localeCompare(a.openedAt);
  });

  const counts: Record<PlatformActionKind, number> = {
    incident: incidents.rowCount ?? incidents.rows.length,
    ticket: tickets.rowCount ?? tickets.rows.length,
    grant: grants.rowCount ?? grants.rows.length,
    break_glass_review: reviews.rowCount ?? reviews.rows.length,
    tenant_gate: gates.rowCount ?? gates.rows.length,
  };

  return {
    generatedAt: new Date().toISOString(),
    scopeNote:
      'Open incidents, support tickets, pending grants, break-glass reviews still missing a recorded retrospective, and schools stuck in a failure or offboarding state. Counts are control-plane rows only — not pupil or finance records, and not a separate task database.',
    counts,
    items: items.slice(0, limit),
  };
}

export function renderPlatformActionQueueCsv(queue: PlatformActionQueue): string {
  const header = ['kind', 'severity', 'status', 'owner', 'opened_at', 'title'];
  const lines = [header.join(',')];
  for (const item of queue.items) {
    lines.push(
      [
        csvCell(item.kind),
        csvCell(item.severity),
        csvCell(item.status),
        csvCell(item.owner),
        csvCell(item.openedAt),
        csvCell(item.title),
      ].join(','),
    );
  }
  lines.push('');
  lines.push(`# generated_at,${csvCell(queue.generatedAt)}`);
  return lines.join('\r\n');
}
