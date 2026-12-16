import type { Pool } from 'pg';
import { boundedInt } from './bounded-int.js';
import { csvCell } from './csv-safe.js';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';

/** Operational follow-up only. None of these means the school accepted a binding agreement. */
export const DPA_FOLLOW_UPS = ['not_started', 'copy_requested', 'copy_sent', 'blocked'] as const;
export type DpaFollowUp = (typeof DPA_FOLLOW_UPS)[number];

export const PLATFORM_DPA_ARTEFACT = {
  evidenceRef: 'docs/44-od12-dpa-owner-draft.md',
  artefactStatus: 'owner_draft_recorded',
  recordedOn: '2026-10-27',
  legalClaim: 'not_claimed',
  publicWeb: 'draft_not_published',
  targetB: 'deferred',
  scopeNote:
    'The owner draft is on file. This tracker records whether a school has been offered a copy for its own records. It does not record legal acceptance, counsel review, NDPA certification, or permission to use live school data.',
} as const;

export type PlatformDpaSchoolRow = {
  tenantId: string;
  slug: string;
  displayName: string;
  lifecycleState: string;
  followUp: DpaFollowUp;
  note: string;
  updatedAt: string | null;
};

export type PlatformDpaTracker = {
  generatedAt: string;
  artefact: typeof PLATFORM_DPA_ARTEFACT;
  total: number;
  counts: Record<DpaFollowUp, number>;
  schools: PlatformDpaSchoolRow[];
};

function asFollowUp(value: string): DpaFollowUp {
  return (DPA_FOLLOW_UPS as readonly string[]).includes(value) ? (value as DpaFollowUp) : 'not_started';
}

export async function getPlatformDpaTracker(
  pool: Pool,
  opts: { q?: string; limit?: number } = {},
): Promise<PlatformDpaTracker> {
  const limit = boundedInt(opts.limit, 200, 1, 500);
  const q = opts.q?.trim().toLowerCase();
  const params: unknown[] = [];
  const where: string[] = [];
  if (q) {
    params.push(`%${q}%`);
    where.push(
      `(lower(t.slug) LIKE $${params.length} OR lower(t.display_name) LIKE $${params.length})`,
    );
  }
  params.push(limit);
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const schools = await pool.query(
    `SELECT t.id, t.slug, t.display_name, t.lifecycle_state,
            COALESCE(s.follow_up, 'not_started') AS follow_up,
            COALESCE(s.note, '') AS note,
            s.updated_at
     FROM tenants t
     LEFT JOIN platform_dpa_school_status s ON s.tenant_id = t.id
     ${whereSql}
     ORDER BY t.slug
     LIMIT $${params.length}`,
    params,
  );

  const counts: Record<DpaFollowUp, number> = {
    not_started: 0,
    copy_requested: 0,
    copy_sent: 0,
    blocked: 0,
  };
  const rows: PlatformDpaSchoolRow[] = schools.rows.map((r) => {
    const followUp = asFollowUp(String(r.follow_up));
    counts[followUp] += 1;
    return {
      tenantId: String(r.id),
      slug: String(r.slug),
      displayName: String(r.display_name),
      lifecycleState: String(r.lifecycle_state),
      followUp,
      note: String(r.note ?? ''),
      updatedAt: r.updated_at ? new Date(r.updated_at as string | Date).toISOString() : null,
    };
  });

  return {
    generatedAt: new Date().toISOString(),
    artefact: PLATFORM_DPA_ARTEFACT,
    total: rows.length,
    counts,
    schools: rows,
  };
}

export async function setPlatformDpaFollowUp(
  pool: Pool,
  input: { actorId: string; tenantId: string; followUp: string; note?: string },
): Promise<{ tenantId: string; followUp: DpaFollowUp }> {
  const followUp = String(input.followUp ?? '').trim();
  if (!(DPA_FOLLOW_UPS as readonly string[]).includes(followUp)) {
    throw new TenantAccessError(
      'DPA_FOLLOW_UP_INVALID',
      'Follow-up must be not_started, copy_requested, copy_sent, or blocked. This tracker cannot mark a school as legally accepted.',
    );
  }
  const note = String(input.note ?? '').trim();
  if (note.length > 500) {
    throw new TenantAccessError('DPA_NOTE_INVALID', 'Note must be 500 characters or fewer');
  }
  const tenant = await pool.query(`SELECT id FROM tenants WHERE id = $1`, [input.tenantId]);
  if (!tenant.rowCount) throw new TenantAccessError('TENANT_UNKNOWN', 'Unknown school');

  await pool.query(
    `INSERT INTO platform_dpa_school_status
       (tenant_id, follow_up, note, updated_by_platform_account_id, updated_at)
     VALUES ($1,$2,$3,$4, now())
     ON CONFLICT (tenant_id) DO UPDATE
       SET follow_up = EXCLUDED.follow_up,
           note = EXCLUDED.note,
           updated_by_platform_account_id = EXCLUDED.updated_by_platform_account_id,
           updated_at = now()`,
    [input.tenantId, followUp, note, input.actorId],
  );
  await pool.query(
    `INSERT INTO audit_events (id, actor_type, actor_id, tenant_id, action, outcome, meta)
     VALUES ($1, 'platform', $2, $3, 'platform.dpa.follow_up', 'ok', $4::jsonb)`,
    [
      newId(),
      input.actorId,
      input.tenantId,
      JSON.stringify({ followUp, legalClaim: 'not_claimed' }),
    ],
  );
  return { tenantId: input.tenantId, followUp: followUp as DpaFollowUp };
}

export function renderPlatformDpaTrackerCsv(tracker: PlatformDpaTracker): string {
  const header = [
    'slug',
    'display_name',
    'lifecycle_state',
    'follow_up',
    'note',
    'updated_at',
    'artefact_status',
    'legal_claim',
  ];
  const lines = [header.join(',')];
  for (const s of tracker.schools) {
    lines.push(
      [
        csvCell(s.slug),
        csvCell(s.displayName),
        csvCell(s.lifecycleState),
        csvCell(s.followUp),
        csvCell(s.note),
        csvCell(s.updatedAt),
        csvCell(tracker.artefact.artefactStatus),
        csvCell(tracker.artefact.legalClaim),
      ].join(','),
    );
  }
  lines.push('');
  lines.push(`# evidence_ref,${csvCell(tracker.artefact.evidenceRef)}`);
  lines.push(`# generated_at,${csvCell(tracker.generatedAt)}`);
  return lines.join('\r\n');
}
