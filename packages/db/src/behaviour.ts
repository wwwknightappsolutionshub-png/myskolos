import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function requireUuid(value: string, field: string): string {
  if (!UUID_RE.test(value)) throw new TenantAccessError('VALIDATION_ERROR', `${field} is invalid`);
  return value;
}

function requireDate(value: string, field: string): string {
  const d = String(value ?? '').trim();
  if (!ISO_DATE.test(d)) throw new TenantAccessError('VALIDATION_ERROR', `${field} must be YYYY-MM-DD`);
  return d;
}

function isoDate(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

function isoTs(v: unknown): string {
  return new Date(String(v)).toISOString();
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
     VALUES ($1,$2,$3,'behaviour_incident',$4,$5)`,
    [newId(), accountId, action, entityId, summary.slice(0, 240)],
  );
}

export async function behaviourCaps(client: PoolClient, accountId: string) {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  const healthOfficer = await accountHasRole(client, accountId, 'health_officer');
  const teacher = await accountHasRole(client, accountId, 'teacher');
  const parent = await accountHasRole(client, accountId, 'parent');
  const student = await accountHasRole(client, accountId, 'student');
  return {
    admin,
    healthOfficer,
    teacher,
    parent,
    student,
    canReport: admin || healthOfficer || teacher,
    canDecide: admin,
    canStaffView: admin || healthOfficer || teacher,
  };
}

export function staffMayViewStudentBehaviour(roles: string[]): boolean {
  return (
    roles.includes('school_admin') ||
    roles.includes('teacher') ||
    roles.includes('health_officer')
  );
}

async function requireReporter(client: PoolClient, accountId: string) {
  const caps = await behaviourCaps(client, accountId);
  if (!caps.canReport) throw new TenantAccessError('BEHAVIOUR_FORBIDDEN', 'Not allowed');
  return caps;
}

function canSeeIncidentRow(
  caps: Awaited<ReturnType<typeof behaviourCaps>>,
  row: { created_by: unknown; assigned_to: unknown },
  accountId: string,
): boolean {
  if (caps.admin) return true;
  if (String(row.created_by) === accountId) return true;
  if (row.assigned_to && String(row.assigned_to) === accountId) return true;
  return false;
}

export async function listBehaviourIncidents(client: PoolClient, accountId: string) {
  const caps = await requireReporter(client, accountId);
  const rows = await client.query(
    `SELECT i.id, i.happened_on, i.title, i.body, i.status, i.created_at, i.created_by, i.assigned_to,
            a.display_name AS created_by_name, asg.display_name AS assigned_name
     FROM behaviour_incidents i
     JOIN school_accounts a ON a.id = i.created_by
     LEFT JOIN school_accounts asg ON asg.id = i.assigned_to
     WHERE ($1::boolean = TRUE OR i.created_by = $2 OR i.assigned_to = $2)
     ORDER BY i.happened_on DESC, i.created_at DESC
     LIMIT 200`,
    [caps.admin, accountId],
  );
  const people = await client.query(
    `SELECT s.incident_id, s.student_id, sp.given_name, sp.family_name
     FROM behaviour_incident_students s
     JOIN student_profiles sp ON sp.id = s.student_id
     WHERE s.incident_id = ANY($1::uuid[])`,
    [rows.rows.map((r) => r.id)],
  );
  const byIncident = new Map<string, Array<{ studentId: string; name: string }>>();
  for (const p of people.rows) {
    const id = String(p.incident_id);
    const list = byIncident.get(id) ?? [];
    list.push({ studentId: String(p.student_id), name: `${p.given_name} ${p.family_name}`.trim() });
    byIncident.set(id, list);
  }
  const incidents = rows.rows.map((r) => ({
    id: String(r.id),
    happenedOn: isoDate(r.happened_on),
    title: String(r.title),
    body: String(r.body),
    status: String(r.status),
    createdAt: isoTs(r.created_at),
    createdBy: String(r.created_by_name),
    assignedTo: r.assigned_to ? String(r.assigned_to) : null,
    assignedName: r.assigned_name ? String(r.assigned_name) : null,
    students: byIncident.get(String(r.id)) ?? [],
    canDecide: caps.canDecide && String(r.status) === 'open',
  }));
  const scope = `($1::boolean = TRUE OR created_by = $2 OR assigned_to = $2)`;
  const counts = await client.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE status = 'open')::int AS open,
            count(*) FILTER (WHERE status = 'decided')::int AS decided
     FROM behaviour_incidents
     WHERE ${scope}`,
    [caps.admin, accountId],
  );
  const months = await client.query(
    `SELECT to_char(happened_on, 'YYYY-MM') AS month, count(*)::int AS count
     FROM behaviour_incidents
     WHERE ${scope}
     GROUP BY 1
     ORDER BY 1`,
    [caps.admin, accountId],
  );
  const row = counts.rows[0];
  return {
    incidents,
    summary: {
      total: Number(row?.total ?? 0),
      open: Number(row?.open ?? 0),
      decided: Number(row?.decided ?? 0),
      byMonth: months.rows.map((m) => ({ month: String(m.month), count: Number(m.count) })),
    },
  };
}

export async function getBehaviourIncident(client: PoolClient, accountId: string, incidentId: string) {
  const caps = await requireReporter(client, accountId);
  const id = requireUuid(incidentId, 'incidentId');
  const row = await client.query(
    `SELECT i.*, a.display_name AS created_by_name, asg.display_name AS assigned_name
     FROM behaviour_incidents i
     JOIN school_accounts a ON a.id = i.created_by
     LEFT JOIN school_accounts asg ON asg.id = i.assigned_to
     WHERE i.id = $1`,
    [id],
  );
  if (!row.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Incident not found');
  if (!canSeeIncidentRow(caps, row.rows[0] as { created_by: unknown; assigned_to: unknown }, accountId)) {
    throw new TenantAccessError('BEHAVIOUR_FORBIDDEN', 'Not allowed');
  }
  await audit(client, accountId, 'behaviour.incident.read', id, 'Sensitive incident read');
  const students = await client.query(
    `SELECT s.student_id, sp.given_name, sp.family_name
     FROM behaviour_incident_students s
     JOIN student_profiles sp ON sp.id = s.student_id
     WHERE s.incident_id = $1`,
    [id],
  );
  const decision = await client.query(
    `SELECT outcome, confidential_notes, decided_at, decided_by FROM behaviour_decisions WHERE incident_id = $1`,
    [id],
  );
  const followups = await client.query(
    `SELECT id, body, due_on, status, created_at, completed_at FROM behaviour_followups
     WHERE incident_id = $1 ORDER BY created_at ASC`,
    [id],
  );
  const r = row.rows[0] as Record<string, unknown>;
  const d = decision.rows[0];
  return {
    incident: {
      id,
      happenedOn: isoDate(r.happened_on),
      title: String(r.title),
      body: String(r.body),
      status: String(r.status),
      createdAt: isoTs(r.created_at),
      createdBy: String(r.created_by_name),
      assignedTo: r.assigned_to ? String(r.assigned_to) : null,
      assignedName: r.assigned_name ? String(r.assigned_name) : null,
      students: students.rows.map((s) => ({
        studentId: String(s.student_id),
        name: `${s.given_name} ${s.family_name}`.trim(),
      })),
      canDecide: caps.canDecide && String(r.status) === 'open',
    },
    decision: d
      ? {
          outcome: String(d.outcome),
          confidentialNotes: d.confidential_notes ? String(d.confidential_notes) : null,
          decidedAt: isoTs(d.decided_at),
          decidedBy: String(d.decided_by),
        }
      : null,
    followups: followups.rows.map((f) => ({
      id: String(f.id),
      body: String(f.body),
      dueOn: f.due_on ? isoDate(f.due_on) : null,
      status: String(f.status),
      createdAt: isoTs(f.created_at),
      completedAt: f.completed_at ? isoTs(f.completed_at) : null,
    })),
  };
}

export async function assignBehaviourIncident(
  client: PoolClient,
  accountId: string,
  incidentId: string,
  assigneeAccountId: string,
) {
  const caps = await behaviourCaps(client, accountId);
  if (!caps.admin) throw new TenantAccessError('BEHAVIOUR_FORBIDDEN', 'school_admin required');
  const id = requireUuid(incidentId, 'incidentId');
  const assignee = requireUuid(assigneeAccountId, 'assigneeAccountId');
  const cur = await client.query(`SELECT id, status FROM behaviour_incidents WHERE id = $1`, [id]);
  if (!cur.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Incident not found');
  const staff = await client.query(
    `SELECT 1 FROM account_roles
     WHERE account_id = $1 AND role_id IN ('school_admin','teacher','health_officer') LIMIT 1`,
    [assignee],
  );
  if (!staff.rows[0]) throw new TenantAccessError('VALIDATION_ERROR', 'Assignee must be school staff');
  await client.query(`UPDATE behaviour_incidents SET assigned_to = $2 WHERE id = $1`, [id, assignee]);
  await audit(client, accountId, 'behaviour.incident.assign', id, assignee);
  return getBehaviourIncident(client, accountId, id);
}

export async function decideBehaviourIncident(
  client: PoolClient,
  accountId: string,
  incidentId: string,
  input: { outcome: string; confidentialNotes?: string | undefined },
) {
  const caps = await behaviourCaps(client, accountId);
  if (!caps.canDecide) throw new TenantAccessError('BEHAVIOUR_FORBIDDEN', 'school_admin required');
  const id = requireUuid(incidentId, 'incidentId');
  const outcome = String(input.outcome ?? '').trim();
  if (outcome.length < 2 || outcome.length > 400) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Decision outcome is required');
  }
  const notes = input.confidentialNotes ? String(input.confidentialNotes).trim().slice(0, 4000) : null;
  await client.query('BEGIN');
  try {
    const cur = await client.query(`SELECT id, status FROM behaviour_incidents WHERE id = $1 FOR UPDATE`, [id]);
    if (!cur.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Incident not found');
    if (String(cur.rows[0].status) !== 'open') {
      throw new TenantAccessError('BEHAVIOUR_DECIDED', 'This incident already has a decision');
    }
    await client.query(
      `INSERT INTO behaviour_decisions (id, incident_id, outcome, confidential_notes, decided_by)
       VALUES ($1,$2,$3,$4,$5)`,
      [newId(), id, outcome, notes, accountId],
    );
    await client.query(`UPDATE behaviour_incidents SET status = 'decided' WHERE id = $1`, [id]);
    await audit(client, accountId, 'behaviour.incident.decide', id, outcome.slice(0, 120));
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    if ((err as { code?: string }).code === '23505') {
      throw new TenantAccessError('BEHAVIOUR_DECIDED', 'This incident already has a decision');
    }
    throw err;
  }
  return getBehaviourIncident(client, accountId, id);
}

export async function addBehaviourFollowup(
  client: PoolClient,
  accountId: string,
  incidentId: string,
  input: { body: string; dueOn?: string | undefined },
) {
  const caps = await requireReporter(client, accountId);
  const id = requireUuid(incidentId, 'incidentId');
  const cur = await client.query(`SELECT * FROM behaviour_incidents WHERE id = $1`, [id]);
  if (!cur.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Incident not found');
  if (!canSeeIncidentRow(caps, cur.rows[0] as { created_by: unknown; assigned_to: unknown }, accountId)) {
    throw new TenantAccessError('BEHAVIOUR_FORBIDDEN', 'Not allowed');
  }
  const body = String(input.body ?? '').trim();
  if (body.length < 2 || body.length > 800) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Follow-up is required');
  }
  const dueOn = input.dueOn ? requireDate(input.dueOn, 'dueOn') : null;
  const fid = newId();
  await client.query(
    `INSERT INTO behaviour_followups (id, incident_id, body, due_on, created_by)
     VALUES ($1,$2,$3,$4::date,$5)`,
    [fid, id, body, dueOn, accountId],
  );
  await audit(client, accountId, 'behaviour.followup.create', id, body.slice(0, 120));
  return getBehaviourIncident(client, accountId, id);
}

export async function completeBehaviourFollowup(
  client: PoolClient,
  accountId: string,
  followupId: string,
) {
  const caps = await requireReporter(client, accountId);
  const fid = requireUuid(followupId, 'followupId');
  const row = await client.query(
    `SELECT f.*, i.created_by, i.assigned_to
     FROM behaviour_followups f
     JOIN behaviour_incidents i ON i.id = f.incident_id
     WHERE f.id = $1`,
    [fid],
  );
  if (!row.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Follow-up not found');
  if (!canSeeIncidentRow(caps, row.rows[0] as { created_by: unknown; assigned_to: unknown }, accountId)) {
    throw new TenantAccessError('BEHAVIOUR_FORBIDDEN', 'Not allowed');
  }
  if (String(row.rows[0].status) !== 'open') {
    throw new TenantAccessError('BEHAVIOUR_FOLLOWUP_DONE', 'Follow-up is already done');
  }
  await client.query(
    `UPDATE behaviour_followups SET status = 'done', completed_at = now(), completed_by = $2 WHERE id = $1`,
    [fid, accountId],
  );
  await audit(client, accountId, 'behaviour.followup.complete', String(row.rows[0].incident_id), fid);
  return getBehaviourIncident(client, accountId, String(row.rows[0].incident_id));
}
