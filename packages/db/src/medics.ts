import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';
import { validateDocumentUpload } from './file-validation.js';
import { resolveDocMaxBytes } from './file-limits.js';
import { getPrivateObjectStore } from './file-storage.js';
import { getFileScanner, scanAuthorizesAcceptance } from './file-scan.js';
import { createInAppNotification } from './messaging.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^\d{2}:\d{2}$/;

function requireUuid(value: string, field: string): string {
  if (!UUID_RE.test(value)) throw new TenantAccessError('VALIDATION_ERROR', `${field} is invalid`);
  return value;
}

function requireDate(value: string, field: string): string {
  if (!ISO_DATE.test(value)) throw new TenantAccessError('VALIDATION_ERROR', `${field} is invalid`);
  return value;
}

function isoDate(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

function isoTime(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v);
  const m = s.match(/^(\d{2}:\d{2})/);
  return m ? m[1]! : null;
}

async function audit(
  client: PoolClient,
  accountId: string,
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
): Promise<void> {
  await client.query(
    `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [newId(), accountId, action, entityType, entityId, summary.slice(0, 240)],
  );
}

export async function medicsCaps(client: PoolClient, accountId: string) {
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
    canStaff: admin || healthOfficer || teacher,
    canWriteHealth: admin || healthOfficer,
    canWriteSickbay: admin || healthOfficer,
    canWriteBehaviour: admin || healthOfficer || teacher,
    canApproveDiscipline: admin,
    canParentHealth: parent || student,
  };
}

async function requireStaff(client: PoolClient, accountId: string) {
  const caps = await medicsCaps(client, accountId);
  if (!caps.canStaff) throw new TenantAccessError('MEDICS_FORBIDDEN', 'Not allowed');
  return caps;
}

async function requireStudent(client: PoolClient, studentId: string) {
  requireUuid(studentId, 'studentId');
  const row = await client.query(`SELECT id FROM student_profiles WHERE id = $1`, [studentId]);
  if (!row.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Student not found');
}

async function isLinkedGuardian(
  client: PoolClient,
  accountId: string,
  studentId: string,
): Promise<boolean> {
  const row = await client.query(
    `SELECT 1
     FROM guardians g
     JOIN student_guardian_links l ON l.guardian_id = g.id
     WHERE g.account_id = $1 AND l.student_id = $2
     LIMIT 1`,
    [accountId, studentId],
  );
  return Boolean(row.rows[0]);
}

async function isOwnStudent(
  client: PoolClient,
  accountId: string,
  studentId: string,
): Promise<boolean> {
  const row = await client.query(
    `SELECT 1 FROM student_profiles WHERE id = $1 AND account_id = $2 LIMIT 1`,
    [studentId, accountId],
  );
  return Boolean(row.rows[0]);
}

export async function medicsContext(client: PoolClient, accountId: string) {
  const caps = await requireStaff(client, accountId);
  const classes = await client.query(`SELECT id, name FROM class_groups ORDER BY name LIMIT 300`);
  return {
    caps,
    classes: classes.rows.map((r) => ({ id: String(r.id), name: String(r.name) })),
  };
}

export async function listHealthRoster(
  client: PoolClient,
  accountId: string,
  input: { q?: string; classGroupId?: string },
) {
  await requireStaff(client, accountId);
  const params: unknown[] = [];
  const clauses = [`sp.status = 'active'`];
  if (input.q && input.q.trim()) {
    params.push(`%${input.q.trim().slice(0, 80).replace(/[%_]/g, '')}%`);
    clauses.push(
      `(sp.given_name ILIKE $${params.length} OR sp.family_name ILIKE $${params.length} OR COALESCE(sp.admission_number,'') ILIKE $${params.length} OR concat_ws(' ', sp.given_name, sp.family_name) ILIKE $${params.length})`,
    );
  }
  if (input.classGroupId) {
    params.push(requireUuid(input.classGroupId, 'classGroupId'));
    clauses.push(`e.class_group_id = $${params.length}`);
  }
  const rows = await client.query(
    `SELECT sp.id, sp.given_name, sp.family_name, sp.admission_number, sp.created_at,
            hp.updated_at AS last_updated, cg.name AS class_name,
            hp.allergies, hp.conditions
     FROM student_profiles sp
     LEFT JOIN student_health_profiles hp ON hp.student_id = sp.id
     LEFT JOIN LATERAL (
       SELECT e.class_group_id
       FROM student_enrolments e
       WHERE e.student_id = sp.id AND e.status = 'enrolled'
       ORDER BY e.started_on DESC
       LIMIT 1
     ) e ON true
     LEFT JOIN class_groups cg ON cg.id = e.class_group_id
     WHERE ${clauses.join(' AND ')}
     ORDER BY sp.family_name, sp.given_name
     LIMIT 300`,
    params,
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    name: `${r.given_name} ${r.family_name}`.trim(),
    admissionNumber: r.admission_number == null ? null : String(r.admission_number),
    className: r.class_name == null ? '—' : String(r.class_name),
    openedOn: r.created_at ? String(r.created_at) : null,
    lastUpdated: r.last_updated ? String(r.last_updated) : null,
    allergies: r.allergies ? String(r.allergies) : '',
    conditions: r.conditions ? String(r.conditions) : '',
  }));
}

export async function searchMedicsStudents(client: PoolClient, accountId: string, q: string) {
  await requireStaff(client, accountId);
  const query = q.trim().slice(0, 80);
  if (query.length < 1) return [];
  const like = `%${query.replace(/[%_]/g, '')}%`;
  const rows = await client.query(
    `SELECT sp.id, sp.given_name, sp.family_name, sp.admission_number
     FROM student_profiles sp
     WHERE sp.status = 'active'
       AND (sp.given_name ILIKE $1 OR sp.family_name ILIKE $1 OR COALESCE(sp.admission_number,'') ILIKE $1
            OR concat_ws(' ', sp.given_name, sp.family_name) ILIKE $1)
     ORDER BY sp.family_name, sp.given_name
     LIMIT 15`,
    [like],
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    name: `${r.given_name} ${r.family_name}`.trim(),
    admissionNumber: r.admission_number == null ? null : String(r.admission_number),
  }));
}

export async function searchMedicsStaff(client: PoolClient, accountId: string, q: string) {
  await requireStaff(client, accountId);
  const query = q.trim().slice(0, 80);
  if (query.length < 1) return [];
  const like = `%${query.replace(/[%_]/g, '')}%`;
  const rows = await client.query(
    `SELECT a.id, a.display_name
     FROM school_accounts a
     JOIN staff_profiles s ON s.account_id = a.id
     WHERE a.status = 'active'
       AND (a.display_name ILIKE $1 OR s.given_name ILIKE $1 OR s.family_name ILIKE $1)
     ORDER BY a.display_name
     LIMIT 15`,
    [like],
  );
  return rows.rows.map((r) => ({ accountId: String(r.id), name: String(r.display_name) }));
}

function mapHealth(
  r: Record<string, unknown> | undefined,
  student: Record<string, unknown>,
  extra?: { className?: string; limited?: boolean },
) {
  return {
    studentId: String(student.id),
    name: `${student.given_name} ${student.family_name}`.trim(),
    admissionNumber: student.admission_number == null ? null : String(student.admission_number),
    className: extra?.className ?? '—',
    limited: Boolean(extra?.limited),
    bloodGroup: extra?.limited ? '' : r ? String(r.blood_group ?? '') : '',
    genotype: extra?.limited ? '' : r ? String(r.genotype ?? '') : '',
    allergies: r ? String(r.allergies ?? '') : '',
    conditions: r ? String(r.conditions ?? '') : '',
    medications: extra?.limited ? '' : r ? String(r.medications ?? '') : '',
    doctorName: extra?.limited ? '' : r ? String(r.doctor_name ?? '') : '',
    hospital: extra?.limited ? '' : r ? String(r.hospital ?? '') : '',
    insurance: extra?.limited ? '' : r ? String(r.insurance ?? '') : '',
    emergencyName: r ? String(r.emergency_name ?? '') : '',
    emergencyPhone: r ? String(r.emergency_phone ?? '') : '',
    notesStaff: extra?.limited ? '' : r ? String(r.notes_staff ?? '') : '',
    notesParent: extra?.limited ? '' : r ? String(r.notes_parent ?? '') : '',
    updatedAt: r?.updated_at ? String(r.updated_at) : null,
  };
}

export async function getHealthProfile(client: PoolClient, accountId: string, studentId: string) {
  const caps = await requireStaff(client, accountId);
  await requireStudent(client, studentId);
  const student = await client.query(
    `SELECT sp.id, sp.given_name, sp.family_name, sp.admission_number, cg.name AS class_name
     FROM student_profiles sp
     LEFT JOIN LATERAL (
       SELECT e.class_group_id
       FROM student_enrolments e
       WHERE e.student_id = sp.id AND e.status = 'enrolled'
       ORDER BY e.started_on DESC
       LIMIT 1
     ) en ON true
     LEFT JOIN class_groups cg ON cg.id = en.class_group_id
     WHERE sp.id = $1`,
    [studentId],
  );
  const profile = await client.query(`SELECT * FROM student_health_profiles WHERE student_id = $1`, [
    studentId,
  ]);
  const limited = Boolean(caps.teacher && !caps.admin && !caps.healthOfficer);
  const mapped = mapHealth(
    profile.rows[0] as Record<string, unknown> | undefined,
    student.rows[0] as Record<string, unknown>,
    {
      className: student.rows[0]?.class_name ? String(student.rows[0].class_name) : '—',
      limited,
    },
  );
  if (limited) {
    return { profile: mapped, vaccinations: [] as Array<{ id: string; vaccineName: string; givenOn: string }>, sickbay: [] as Array<{
      id: string;
      visitedOn: string;
      visitedAt: string | null;
      reason: string;
      outcome: string | null;
    }> };
  }
  const vaccines = await client.query(
    `SELECT id, vaccine_name, given_on FROM student_vaccinations WHERE student_id = $1 ORDER BY given_on DESC`,
    [studentId],
  );
  const visits = await client.query(
    `SELECT id, visited_on, visited_at, reason, outcome, action_taken, sent_home, share_with_parent
     FROM student_sickbay_visits WHERE student_id = $1
     ORDER BY visited_on DESC, created_at DESC`,
    [studentId],
  );
  return {
    profile: mapped,
    vaccinations: vaccines.rows.map((v) => ({
      id: String(v.id),
      vaccineName: String(v.vaccine_name),
      givenOn: isoDate(v.given_on as Date | string),
    })),
    sickbay: visits.rows.map((v) => ({
      id: String(v.id),
      visitedOn: isoDate(v.visited_on as Date | string),
      visitedAt: isoTime(v.visited_at),
      reason: String(v.reason),
      actionTaken: v.action_taken ? String(v.action_taken) : v.outcome ? String(v.outcome) : null,
      outcome: v.outcome ? String(v.outcome) : null,
      sentHome: Boolean(v.sent_home),
      shareWithParent: Boolean(v.share_with_parent),
    })),
  };
}

export async function upsertHealthProfile(
  client: PoolClient,
  accountId: string,
  studentId: string,
  input: {
    bloodGroup?: string | undefined;
    genotype?: string | undefined;
    allergies?: string | undefined;
    conditions?: string | undefined;
    medications?: string | undefined;
    doctorName?: string | undefined;
    hospital?: string | undefined;
    insurance?: string | undefined;
    emergencyName?: string | undefined;
    emergencyPhone?: string | undefined;
    notesStaff?: string | undefined;
    notesParent?: string | undefined;
  },
) {
  const caps = await requireStaff(client, accountId);
  if (!caps.canWriteHealth) throw new TenantAccessError('MEDICS_FORBIDDEN', 'Not allowed');
  await requireStudent(client, studentId);
  await client.query(
    `INSERT INTO student_health_profiles (
       student_id, blood_group, genotype, allergies, conditions, medications,
       doctor_name, hospital, insurance, emergency_name, emergency_phone,
       notes_staff, notes_parent, updated_by, updated_at
     ) VALUES (
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,now()
     )
     ON CONFLICT (student_id) DO UPDATE SET
       blood_group = EXCLUDED.blood_group,
       genotype = EXCLUDED.genotype,
       allergies = EXCLUDED.allergies,
       conditions = EXCLUDED.conditions,
       medications = EXCLUDED.medications,
       doctor_name = EXCLUDED.doctor_name,
       hospital = EXCLUDED.hospital,
       insurance = EXCLUDED.insurance,
       emergency_name = EXCLUDED.emergency_name,
       emergency_phone = EXCLUDED.emergency_phone,
       notes_staff = EXCLUDED.notes_staff,
       notes_parent = EXCLUDED.notes_parent,
       updated_by = EXCLUDED.updated_by,
       updated_at = now()`,
    [
      studentId,
      input.bloodGroup ?? '',
      (input.genotype ?? '').slice(0, 40),
      (input.allergies ?? '').slice(0, 2000),
      (input.conditions ?? '').slice(0, 2000),
      (input.medications ?? '').slice(0, 2000),
      (input.doctorName ?? '').slice(0, 160),
      (input.hospital ?? '').slice(0, 160),
      (input.insurance ?? '').slice(0, 160),
      (input.emergencyName ?? '').slice(0, 160),
      (input.emergencyPhone ?? '').slice(0, 40),
      (input.notesStaff ?? '').slice(0, 4000),
      (input.notesParent ?? '').slice(0, 2000),
      accountId,
    ],
  );
  await audit(client, accountId, 'medics.health_upsert', 'student_health_profile', studentId, 'Health profile saved');
  return getHealthProfile(client, accountId, studentId);
}

export async function addMedicsVaccination(
  client: PoolClient,
  accountId: string,
  studentId: string,
  input: { vaccineName: string; givenOn: string },
) {
  const caps = await requireStaff(client, accountId);
  if (!caps.canWriteHealth) throw new TenantAccessError('MEDICS_FORBIDDEN', 'Not allowed');
  await requireStudent(client, studentId);
  const name = input.vaccineName.trim();
  if (!name) throw new TenantAccessError('VACCINE_NAME', 'Vaccine is required');
  const id = newId();
  await client.query(
    `INSERT INTO student_vaccinations (id, student_id, vaccine_name, given_on, created_by)
     VALUES ($1,$2,$3,$4::date,$5)`,
    [id, studentId, name.slice(0, 120), requireDate(input.givenOn, 'Date given'), accountId],
  );
  return getHealthProfile(client, accountId, studentId);
}

export async function listBehaviourQueue(client: PoolClient, accountId: string) {
  const caps = await requireStaff(client, accountId);
  const incidents = await client.query(
    `SELECT i.id, i.happened_on, i.title, i.body, i.created_at, a.display_name AS created_by_name
     FROM behaviour_incidents i
     JOIN school_accounts a ON a.id = i.created_by
     WHERE ($1::boolean = TRUE OR i.created_by = $2 OR i.assigned_to = $2)
     ORDER BY i.happened_on DESC, i.created_at DESC
     LIMIT 80`,
    [caps.admin, accountId],
  );
  const people = await client.query(
    `SELECT s.incident_id, s.student_id, sp.given_name, sp.family_name
     FROM behaviour_incident_students s
     JOIN student_profiles sp ON sp.id = s.student_id
     WHERE s.incident_id = ANY($1::uuid[])`,
    [incidents.rows.map((r) => r.id)],
  );
  const byIncident = new Map<string, Array<{ studentId: string; name: string }>>();
  for (const p of people.rows) {
    const id = String(p.incident_id);
    const list = byIncident.get(id) ?? [];
    list.push({
      studentId: String(p.student_id),
      name: `${p.given_name} ${p.family_name}`.trim(),
    });
    byIncident.set(id, list);
  }
  const discipline = await client.query(
    `SELECT d.id, d.student_id, d.action_type, d.reason_staff_only, d.status, d.starts_on, d.ends_on, d.created_at,
            sp.given_name, sp.family_name
     FROM student_discipline_actions d
     JOIN student_profiles sp ON sp.id = d.student_id
     WHERE d.status = 'proposed'
       AND ($1::boolean = TRUE OR d.proposed_by = $2)
     ORDER BY d.created_at DESC
     LIMIT 80`,
    [caps.admin, accountId],
  );
  return {
    incidents: incidents.rows.map((r) => ({
      id: String(r.id),
      happenedOn: isoDate(r.happened_on as Date | string),
      title: String(r.title),
      body: String(r.body),
      createdAt: String(r.created_at),
      createdBy: String(r.created_by_name),
      students: byIncident.get(String(r.id)) ?? [],
    })),
    discipline: discipline.rows.map((r) => ({
      id: String(r.id),
      studentId: String(r.student_id),
      studentName: `${r.given_name} ${r.family_name}`.trim(),
      actionType: String(r.action_type),
      reasonStaffOnly: String(r.reason_staff_only),
      status: String(r.status),
      startsOn: r.starts_on ? isoDate(r.starts_on as Date | string) : null,
      endsOn: r.ends_on ? isoDate(r.ends_on as Date | string) : null,
      createdAt: String(r.created_at),
    })),
  };
}

export async function createBehaviourIncident(
  client: PoolClient,
  accountId: string,
  input: {
    happenedOn: string;
    title: string;
    body: string;
    studentIds: string[];
    witnessAccountIds?: string[] | undefined;
  },
) {
  const caps = await requireStaff(client, accountId);
  if (!caps.canWriteBehaviour) throw new TenantAccessError('MEDICS_FORBIDDEN', 'Not allowed');
  const happenedOn = requireDate(input.happenedOn, 'When');
  const title = input.title.trim();
  const body = input.body.trim();
  if (!title || !body) throw new TenantAccessError('VALIDATION_ERROR', 'Title and details are required');
  const studentIds = [...new Set(input.studentIds.map((id) => requireUuid(id, 'studentId')))];
  if (studentIds.length < 1) throw new TenantAccessError('VALIDATION_ERROR', 'Pick at least one student');
  for (const id of studentIds) await requireStudent(client, id);
  const witnesses = [...new Set((input.witnessAccountIds ?? []).map((id) => requireUuid(id, 'witness')))];
  const id = newId();
  await client.query('BEGIN');
  try {
    await client.query(
      `INSERT INTO behaviour_incidents (id, happened_on, title, body, created_by)
       VALUES ($1,$2::date,$3,$4,$5)`,
      [id, happenedOn, title.slice(0, 160), body.slice(0, 4000), accountId],
    );
    for (const studentId of studentIds) {
      await client.query(
        `INSERT INTO behaviour_incident_students (incident_id, student_id) VALUES ($1,$2)`,
        [id, studentId],
      );
      await client.query(
        `INSERT INTO student_behaviour_records (id, student_id, kind, body, happened_on, created_by, incident_id)
         VALUES ($1,$2,'concern',$3,$4::date,$5,$6)`,
        [newId(), studentId, `${title}: ${body}`.slice(0, 4000), happenedOn, accountId, id],
      );
    }
    for (const witness of witnesses) {
      const ok = await client.query(`SELECT id FROM school_accounts WHERE id = $1`, [witness]);
      if (!ok.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Witness account not found');
      await client.query(
        `INSERT INTO behaviour_incident_witnesses (incident_id, account_id) VALUES ($1,$2)`,
        [id, witness],
      );
    }
    await audit(client, accountId, 'medics.incident_create', 'behaviour_incident', id, title.slice(0, 120));
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
  return listBehaviourQueue(client, accountId);
}

export async function decideDiscipline(
  client: PoolClient,
  accountId: string,
  actionId: string,
  decision: 'approved' | 'rejected',
) {
  const caps = await requireStaff(client, accountId);
  if (!caps.canApproveDiscipline) throw new TenantAccessError('MEDICS_FORBIDDEN', 'Not allowed');
  requireUuid(actionId, 'actionId');
  await client.query('BEGIN');
  try {
    const locked = await client.query(
      `SELECT id, status FROM student_discipline_actions WHERE id = $1 FOR UPDATE`,
      [actionId],
    );
    if (!locked.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Discipline action not found');
    if (String(locked.rows[0].status) !== 'proposed') {
      throw new TenantAccessError('DISCIPLINE_DECIDED', 'This action is already decided');
    }
    await client.query(
      `UPDATE student_discipline_actions
       SET status = $2, decided_by = $3, decided_at = now()
       WHERE id = $1`,
      [actionId, decision, accountId],
    );
    await audit(client, accountId, 'medics.discipline_decide', 'student_discipline_action', actionId, decision);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
  return listBehaviourQueue(client, accountId);
}

export async function listSickbayDay(client: PoolClient, accountId: string, visitedOn: string) {
  await requireStaff(client, accountId);
  const day = requireDate(visitedOn, 'Date');
  const rows = await client.query(
    `SELECT v.id, v.student_id, v.visited_on, v.visited_at, v.reason, v.outcome, v.action_taken,
            v.sent_home, v.share_with_parent, v.document_filename, v.created_at,
            sp.given_name, sp.family_name, a.display_name AS created_by_name
     FROM student_sickbay_visits v
     JOIN student_profiles sp ON sp.id = v.student_id
     JOIN school_accounts a ON a.id = v.created_by
     WHERE v.visited_on = $1::date
     ORDER BY v.visited_at NULLS LAST, v.created_at`,
    [day],
  );
  const meds = await client.query(
    `SELECT visit_id, name FROM sickbay_visit_medicines WHERE visit_id = ANY($1::uuid[]) ORDER BY name`,
    [rows.rows.map((r) => r.id)],
  );
  const medByVisit = new Map<string, string[]>();
  for (const m of meds.rows) {
    const id = String(m.visit_id);
    const list = medByVisit.get(id) ?? [];
    list.push(String(m.name));
    medByVisit.set(id, list);
  }
  return rows.rows.map((r) => ({
    id: String(r.id),
    studentId: String(r.student_id),
    studentName: `${r.given_name} ${r.family_name}`.trim(),
    visitedOn: isoDate(r.visited_on as Date | string),
    visitedAt: isoTime(r.visited_at),
    reason: String(r.reason),
    actionTaken: r.action_taken ? String(r.action_taken) : r.outcome ? String(r.outcome) : null,
    outcome: r.outcome ? String(r.outcome) : null,
    sentHome: Boolean(r.sent_home),
    shareWithParent: Boolean(r.share_with_parent),
    medicines: medByVisit.get(String(r.id)) ?? [],
    hasDocument: Boolean(r.document_filename),
    documentFilename: r.document_filename ? String(r.document_filename) : null,
    createdAt: String(r.created_at),
    createdBy: String(r.created_by_name),
  }));
}

export async function createSickbayVisit(
  client: PoolClient,
  accountId: string,
  tenantId: string,
  input: {
    studentId: string;
    visitedOn: string;
    visitedAt?: string;
    reason: string;
    actionTaken?: string;
    outcome?: string;
    shareWithParent?: boolean;
    sentHome?: boolean;
    medicines?: string[];
    file?: { buffer: Buffer; originalName: string; declaredMime?: string };
  },
) {
  const caps = await requireStaff(client, accountId);
  if (!caps.canWriteSickbay) throw new TenantAccessError('MEDICS_FORBIDDEN', 'Not allowed');
  await requireStudent(client, input.studentId);
  const reason = input.reason.trim();
  if (!reason) throw new TenantAccessError('SICKBAY_REASON', 'Reason is required');
  const visitedAt = input.visitedAt?.trim() ?? '';
  if (visitedAt && !HHMM.test(visitedAt)) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Time is invalid');
  }
  let filename: string | null = null;
  let mime: string | null = null;
  let bytes: number | null = null;
  let storageKey: string | null = null;
  let checksum: string | null = null;
  if (input.file) {
    const maxBytes = Math.min(resolveDocMaxBytes(), 5 * 1024 * 1024);
    const validated = validateDocumentUpload({
      originalFilename: input.file.originalName,
      declaredMime: input.file.declaredMime,
      bytes: input.file.buffer,
      maxBytes,
    });
    const scan = await getFileScanner().scan(input.file.buffer, validated.detectedMime);
    if (!scanAuthorizesAcceptance(scan) || scan.status !== 'clean') {
      throw new TenantAccessError('FILE_SCAN_REJECTED', 'Document did not pass malware scan');
    }
    const put = await getPrivateObjectStore().putObject({
      tenantId,
      bytes: input.file.buffer,
      contentType: validated.detectedMime,
    });
    filename = validated.safeOriginalFilename;
    mime = validated.detectedMime;
    bytes = validated.byteSize;
    storageKey = put.storageKey;
    checksum = createHash('sha256').update(input.file.buffer).digest('hex');
  }
  const actionTaken = (input.actionTaken ?? input.outcome ?? '').trim().slice(0, 2000);
  const sentHome = Boolean(input.sentHome);
  const shareWithParent = Boolean(input.shareWithParent);
  const medicines = [...new Set((input.medicines ?? []).map((m) => m.trim()).filter(Boolean))].slice(0, 20);
  const id = newId();
  const visitedOn = requireDate(input.visitedOn, 'Visit date');
  await client.query(
    `INSERT INTO student_sickbay_visits (
       id, student_id, visited_on, visited_at, reason, outcome, action_taken, sent_home, created_by,
       share_with_parent, document_filename, document_mime, document_bytes, document_storage_key, document_checksum
     ) VALUES (
       $1,$2,$3::date,$4::time,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15
     )`,
    [
      id,
      input.studentId,
      visitedOn,
      visitedAt || null,
      reason.slice(0, 2000),
      actionTaken || null,
      actionTaken || null,
      sentHome,
      accountId,
      shareWithParent,
      filename,
      mime,
      bytes,
      storageKey,
      checksum,
    ],
  );
  for (const name of medicines) {
    await client.query(`INSERT INTO sickbay_visit_medicines (id, visit_id, name) VALUES ($1,$2,$3)`, [
      newId(),
      id,
      name.slice(0, 80),
    ]);
    await decrementClinicStock(client, accountId, name, id);
  }
  const child = await client.query(
    `SELECT given_name, family_name FROM student_profiles WHERE id = $1`,
    [input.studentId],
  );
  const childName = `${child.rows[0]?.given_name ?? ''} ${child.rows[0]?.family_name ?? ''}`.trim() || 'Your child';
  const guardians = await client.query(
    `SELECT g.account_id, g.phone
     FROM guardians g
     JOIN student_guardian_links l ON l.guardian_id = g.id
     WHERE l.student_id = $1`,
    [input.studentId],
  );
  const when = visitedAt ? `${visitedOn} ${visitedAt}` : visitedOn;
  const inAppBody = sentHome
    ? `${childName} was sent home from sickbay (${when}).`
    : `${childName} visited sickbay (${when}).`;
  const smsPhones: string[] = [];
  for (const g of guardians.rows) {
    if (g.account_id) {
      await createInAppNotification(client, {
        accountId: String(g.account_id),
        kind: 'medics',
        title: sentHome ? 'Sent home from sickbay' : 'Sickbay visit',
        body: inAppBody,
        href: `/app/portal/children/${input.studentId}`,
        sourceType: 'student_sickbay_visit',
        sourceId: id,
      });
    } else if (sentHome && g.phone && String(g.phone).trim()) {
      smsPhones.push(String(g.phone).trim());
    }
  }
  if (sentHome) {
    await notifyFormTeachers(
      client,
      input.studentId,
      'Sent home from sickbay',
      inAppBody,
      'student_sickbay_visit',
      id,
      '/app/facilities/medics?tab=sickbay',
    );
  }
  await audit(client, accountId, 'medics.sickbay_create', 'student_sickbay_visit', id, reason.slice(0, 120));
  return {
    visits: await listSickbayDay(client, accountId, visitedOn),
    sms: sentHome
      ? {
          phones: smsPhones,
          text: `${childName} was sent home from sickbay.`,
        }
      : { phones: [] as string[], text: '' },
  };
}

export async function downloadSickbayDocument(
  client: PoolClient,
  accountId: string,
  visitId: string,
) {
  requireUuid(visitId, 'visitId');
  const caps = await medicsCaps(client, accountId);
  const row = await client.query(
    `SELECT id, student_id, share_with_parent, document_filename, document_mime, document_storage_key
     FROM student_sickbay_visits WHERE id = $1`,
    [visitId],
  );
  const visit = row.rows[0] as
    | {
        student_id: string;
        share_with_parent: boolean;
        document_filename: string | null;
        document_mime: string | null;
        document_storage_key: string | null;
      }
    | undefined;
  if (!visit) throw new TenantAccessError('NOT_FOUND', 'Visit not found');
  if (!visit.document_storage_key || !visit.document_filename) {
    throw new TenantAccessError('NOT_FOUND', 'No document on this visit');
  }
  if (!caps.canStaff) {
    const linked =
      (await isLinkedGuardian(client, accountId, visit.student_id)) ||
      (await isOwnStudent(client, accountId, visit.student_id));
    if (!linked || !visit.share_with_parent) {
      throw new TenantAccessError('MEDICS_FORBIDDEN', 'Not allowed');
    }
  }
  const file = await getPrivateObjectStore().getObject(visit.document_storage_key);
  return {
    filename: visit.document_filename,
    contentType: visit.document_mime || file.contentType || 'application/octet-stream',
    body: file.bytes,
  };
}

export async function parentHealthView(client: PoolClient, accountId: string, studentId: string) {
  const caps = await medicsCaps(client, accountId);
  if (!caps.canParentHealth) throw new TenantAccessError('MEDICS_FORBIDDEN', 'Not allowed');
  await requireStudent(client, studentId);
  const linked =
    (await isLinkedGuardian(client, accountId, studentId)) || (await isOwnStudent(client, accountId, studentId));
  if (!linked) throw new TenantAccessError('MEDICS_FORBIDDEN', 'Not allowed');
  const student = await client.query(
    `SELECT id, given_name, family_name, admission_number FROM student_profiles WHERE id = $1`,
    [studentId],
  );
  const profile = await client.query(`SELECT * FROM student_health_profiles WHERE student_id = $1`, [
    studentId,
  ]);
  const mapped = mapHealth(profile.rows[0] as Record<string, unknown> | undefined, student.rows[0] as Record<string, unknown>);
  const vaccines = await client.query(
    `SELECT vaccine_name, given_on FROM student_vaccinations WHERE student_id = $1 ORDER BY given_on DESC`,
    [studentId],
  );
  const visits = await client.query(
    `SELECT visited_on, visited_at, reason, outcome, action_taken, sent_home, share_with_parent
     FROM student_sickbay_visits
     WHERE student_id = $1
     ORDER BY visited_on DESC, created_at DESC
     LIMIT 40`,
    [studentId],
  );
  return {
    profile: {
      studentId: mapped.studentId,
      name: mapped.name,
      admissionNumber: mapped.admissionNumber,
      bloodGroup: mapped.bloodGroup,
      genotype: mapped.genotype,
      allergies: mapped.allergies,
      conditions: mapped.conditions,
      medications: mapped.medications,
      doctorName: mapped.doctorName,
      hospital: mapped.hospital,
      insurance: mapped.insurance,
      emergencyName: mapped.emergencyName,
      emergencyPhone: mapped.emergencyPhone,
      notesParent: mapped.notesParent,
    },
    vaccinations: vaccines.rows.map((v) => ({
      vaccineName: String(v.vaccine_name),
      givenOn: isoDate(v.given_on as Date | string),
    })),
    sickbay: visits.rows.map((v) => {
      const shared = Boolean(v.share_with_parent);
      return {
        visitedOn: isoDate(v.visited_on as Date | string),
        visitedAt: isoTime(v.visited_at),
        sentHome: Boolean(v.sent_home),
        shareWithParent: shared,
        reason: shared ? String(v.reason) : null,
        actionTaken: shared ? (v.action_taken ? String(v.action_taken) : v.outcome ? String(v.outcome) : null) : null,
        outcome: shared ? (v.outcome ? String(v.outcome) : null) : null,
      };
    }),
  };
}

async function notifyFormTeachers(
  client: PoolClient,
  studentId: string,
  title: string,
  body: string,
  sourceType: string,
  sourceId: string,
  href: string,
): Promise<void> {
  const enrolment = await client.query(
    `SELECT class_group_id FROM student_enrolments
     WHERE student_id = $1 AND status = 'enrolled'
     ORDER BY started_on DESC LIMIT 1`,
    [studentId],
  );
  const classGroupId = enrolment.rows[0]?.class_group_id;
  if (!classGroupId) return;
  const form = await client.query(
    `SELECT a.id
     FROM form_teacher_assignments f
     JOIN staff_profiles s ON s.id = f.staff_profile_id
     JOIN school_accounts a ON a.id = s.account_id
     WHERE f.class_group_id = $1 AND f.status = 'active' AND a.status = 'active'`,
    [classGroupId],
  );
  for (const r of form.rows) {
    await createInAppNotification(client, {
      accountId: String(r.id),
      kind: 'medics',
      title,
      body,
      href,
      sourceType,
      sourceId,
    });
  }
}

async function decrementClinicStock(
  client: PoolClient,
  accountId: string,
  medicineName: string,
  visitId: string,
): Promise<void> {
  const key = medicineName.trim().toLowerCase();
  if (!key) return;
  const updated = await client.query<{ id: string }>(
    `UPDATE clinic_stock_items
     SET quantity = quantity - 1, updated_by = $2, updated_at = now()
     WHERE lower(trim(name)) = $1 AND quantity > 0
     RETURNING id`,
    [key, accountId],
  );
  if (!updated.rows[0]) return;
  await client.query(
    `INSERT INTO clinic_stock_movements (id, item_id, visit_id, delta, reason, created_by)
     VALUES ($1,$2,$3,-1,'sickbay visit',$4)`,
    [newId(), updated.rows[0].id, visitId, accountId],
  );
}

export async function listAllergyCards(client: PoolClient, accountId: string) {
  await requireStaff(client, accountId);
  const rows = await client.query(
    `SELECT sp.id, sp.given_name, sp.family_name, sp.admission_number, cg.name AS class_name,
            hp.allergies, hp.conditions, hp.emergency_name, hp.emergency_phone
     FROM student_health_profiles hp
     JOIN student_profiles sp ON sp.id = hp.student_id
     LEFT JOIN LATERAL (
       SELECT e.class_group_id
       FROM student_enrolments e
       WHERE e.student_id = sp.id AND e.status = 'enrolled'
       ORDER BY e.started_on DESC LIMIT 1
     ) en ON true
     LEFT JOIN class_groups cg ON cg.id = en.class_group_id
     WHERE sp.status = 'active'
       AND (length(trim(hp.allergies)) > 0 OR length(trim(hp.conditions)) > 0)
     ORDER BY sp.family_name, sp.given_name
     LIMIT 300`,
  );
  return rows.rows.map((r) => ({
    studentId: String(r.id),
    name: `${r.given_name} ${r.family_name}`.trim(),
    admissionNumber: r.admission_number == null ? null : String(r.admission_number),
    className: r.class_name == null ? '—' : String(r.class_name),
    allergies: String(r.allergies ?? ''),
    conditions: String(r.conditions ?? ''),
    emergencyName: String(r.emergency_name ?? ''),
    emergencyPhone: String(r.emergency_phone ?? ''),
  }));
}

export async function listVaccinationRegister(client: PoolClient, accountId: string) {
  await requireStaff(client, accountId);
  const rows = await client.query(
    `SELECT v.id, v.vaccine_name, v.given_on, sp.id AS student_id, sp.given_name, sp.family_name,
            sp.admission_number, cg.name AS class_name
     FROM student_vaccinations v
     JOIN student_profiles sp ON sp.id = v.student_id
     LEFT JOIN LATERAL (
       SELECT e.class_group_id
       FROM student_enrolments e
       WHERE e.student_id = sp.id AND e.status = 'enrolled'
       ORDER BY e.started_on DESC LIMIT 1
     ) en ON true
     LEFT JOIN class_groups cg ON cg.id = en.class_group_id
     ORDER BY v.given_on DESC, sp.family_name
     LIMIT 400`,
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    studentId: String(r.student_id),
    studentName: `${r.given_name} ${r.family_name}`.trim(),
    admissionNumber: r.admission_number == null ? null : String(r.admission_number),
    className: r.class_name == null ? '—' : String(r.class_name),
    vaccineName: String(r.vaccine_name),
    givenOn: isoDate(r.given_on as Date | string),
  }));
}

export async function listClinicStock(client: PoolClient, accountId: string) {
  const caps = await requireStaff(client, accountId);
  if (!caps.canWriteSickbay && !caps.admin) {
    throw new TenantAccessError('MEDICS_FORBIDDEN', 'Not allowed');
  }
  const rows = await client.query(
    `SELECT id, name, unit, quantity, expiry_on, notes, updated_at
     FROM clinic_stock_items
     ORDER BY lower(name)`,
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    unit: String(r.unit),
    quantity: Number(r.quantity),
    expiryOn: r.expiry_on ? isoDate(r.expiry_on as Date | string) : null,
    notes: String(r.notes ?? ''),
    updatedAt: String(r.updated_at),
  }));
}

export async function createClinicStockItem(
  client: PoolClient,
  accountId: string,
  input: {
    name: string;
    unit?: string | undefined;
    quantity?: number | undefined;
    expiryOn?: string | undefined;
    notes?: string | undefined;
  },
) {
  const caps = await requireStaff(client, accountId);
  if (!caps.canWriteSickbay) throw new TenantAccessError('MEDICS_FORBIDDEN', 'Not allowed');
  const name = input.name.trim().slice(0, 80);
  if (!name) throw new TenantAccessError('VALIDATION_ERROR', 'Name is required');
  const unit = (input.unit ?? 'unit').trim().slice(0, 24) || 'unit';
  const quantity = Math.max(0, Math.min(1_000_000, Math.trunc(Number(input.quantity ?? 0))));
  const expiryOn = input.expiryOn?.trim() ? requireDate(input.expiryOn, 'Expiry') : null;
  const notes = (input.notes ?? '').trim().slice(0, 400);
  const id = newId();
  try {
    await client.query(
      `INSERT INTO clinic_stock_items (id, name, unit, quantity, expiry_on, notes, updated_by)
       VALUES ($1,$2,$3,$4,$5::date,$6,$7)`,
      [id, name, unit, quantity, expiryOn, notes, accountId],
    );
  } catch (err) {
    const code = err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
    if (code === '23505') throw new TenantAccessError('STOCK_DUPLICATE', 'That cupboard item already exists');
    throw err;
  }
  if (quantity > 0) {
    await client.query(
      `INSERT INTO clinic_stock_movements (id, item_id, delta, reason, created_by)
       VALUES ($1,$2,$3,'opening balance',$4)`,
      [newId(), id, quantity, accountId],
    );
  }
  await audit(client, accountId, 'medics.stock_create', 'clinic_stock_item', id, name);
  return { items: await listClinicStock(client, accountId) };
}

export async function moveClinicStock(
  client: PoolClient,
  accountId: string,
  itemId: string,
  input: { delta: number; reason?: string | undefined },
) {
  const caps = await requireStaff(client, accountId);
  if (!caps.canWriteSickbay) throw new TenantAccessError('MEDICS_FORBIDDEN', 'Not allowed');
  requireUuid(itemId, 'itemId');
  const delta = Math.trunc(Number(input.delta));
  if (!delta || Math.abs(delta) > 100000) {
    throw new TenantAccessError('VALIDATION_ERROR', 'Quantity change is invalid');
  }
  const reason = (input.reason ?? '').trim().slice(0, 200);
  const updated = await client.query<{ quantity: number }>(
    `UPDATE clinic_stock_items
     SET quantity = quantity + $2, updated_by = $3, updated_at = now()
     WHERE id = $1 AND quantity + $2 >= 0
     RETURNING quantity`,
    [itemId, delta, accountId],
  );
  if (!updated.rows[0]) {
    throw new TenantAccessError('STOCK_INSUFFICIENT', 'Cupboard quantity cannot go below zero');
  }
  await client.query(
    `INSERT INTO clinic_stock_movements (id, item_id, delta, reason, created_by)
     VALUES ($1,$2,$3,$4,$5)`,
    [newId(), itemId, delta, reason || (delta > 0 ? 'restock' : 'used'), accountId],
  );
  await audit(client, accountId, 'medics.stock_move', 'clinic_stock_item', itemId, `${delta}`);
  return { items: await listClinicStock(client, accountId) };
}

export async function listActivityExcuses(client: PoolClient, accountId: string) {
  await requireStaff(client, accountId);
  const rows = await client.query(
    `SELECT x.id, x.student_id, x.kind, x.starts_on, x.ends_on, x.reason, x.status, x.created_at,
            sp.given_name, sp.family_name, sp.admission_number, cg.name AS class_name
     FROM student_activity_excuses x
     JOIN student_profiles sp ON sp.id = x.student_id
     LEFT JOIN LATERAL (
       SELECT e.class_group_id
       FROM student_enrolments e
       WHERE e.student_id = sp.id AND e.status = 'enrolled'
       ORDER BY e.started_on DESC LIMIT 1
     ) en ON true
     LEFT JOIN class_groups cg ON cg.id = en.class_group_id
     ORDER BY x.starts_on DESC, x.created_at DESC
     LIMIT 300`,
  );
  return rows.rows.map((r) => ({
    id: String(r.id),
    studentId: String(r.student_id),
    studentName: `${r.given_name} ${r.family_name}`.trim(),
    admissionNumber: r.admission_number == null ? null : String(r.admission_number),
    className: r.class_name == null ? '—' : String(r.class_name),
    kind: String(r.kind),
    startsOn: isoDate(r.starts_on as Date | string),
    endsOn: isoDate(r.ends_on as Date | string),
    reason: String(r.reason),
    status: String(r.status),
    createdAt: String(r.created_at),
  }));
}

export async function createActivityExcuse(
  client: PoolClient,
  accountId: string,
  input: { studentId: string; startsOn: string; endsOn: string; reason: string },
) {
  const caps = await requireStaff(client, accountId);
  if (!caps.canWriteHealth) throw new TenantAccessError('MEDICS_FORBIDDEN', 'Not allowed');
  await requireStudent(client, input.studentId);
  const reason = input.reason.trim();
  if (!reason) throw new TenantAccessError('VALIDATION_ERROR', 'Reason is required');
  const startsOn = requireDate(input.startsOn, 'Start date');
  const endsOn = requireDate(input.endsOn, 'End date');
  if (endsOn < startsOn) throw new TenantAccessError('VALIDATION_ERROR', 'End date is before start date');
  const id = newId();
  await client.query(
    `INSERT INTO student_activity_excuses (id, student_id, kind, starts_on, ends_on, reason, status, created_by)
     VALUES ($1,$2,'pe_excuse',$3::date,$4::date,$5,'active',$6)`,
    [id, input.studentId, startsOn, endsOn, reason.slice(0, 800), accountId],
  );
  const child = await client.query(`SELECT given_name, family_name FROM student_profiles WHERE id = $1`, [
    input.studentId,
  ]);
  const childName = `${child.rows[0]?.given_name ?? ''} ${child.rows[0]?.family_name ?? ''}`.trim() || 'A pupil';
  await notifyFormTeachers(
    client,
    input.studentId,
    'PE / games excuse',
    `${childName} is excused from PE/games from ${startsOn} to ${endsOn}.`,
    'student_activity_excuse',
    id,
    '/app/facilities/medics?tab=excuses',
  );
  await audit(client, accountId, 'medics.excuse_create', 'student_activity_excuse', id, reason.slice(0, 120));
  return { excuses: await listActivityExcuses(client, accountId) };
}

export async function returnActivityExcuse(client: PoolClient, accountId: string, excuseId: string) {
  const caps = await requireStaff(client, accountId);
  if (!caps.canWriteHealth) throw new TenantAccessError('MEDICS_FORBIDDEN', 'Not allowed');
  requireUuid(excuseId, 'excuseId');
  const row = await client.query<{ student_id: string; status: string }>(
    `UPDATE student_activity_excuses
     SET status = 'closed', kind = 'return_to_class', ends_on = CURRENT_DATE
     WHERE id = $1 AND status = 'active'
     RETURNING student_id, status`,
    [excuseId],
  );
  if (!row.rows[0]) throw new TenantAccessError('EXCUSE_NOT_FOUND', 'Excuse not found or already closed');
  const studentId = String(row.rows[0].student_id);
  const child = await client.query(`SELECT given_name, family_name FROM student_profiles WHERE id = $1`, [
    studentId,
  ]);
  const childName = `${child.rows[0]?.given_name ?? ''} ${child.rows[0]?.family_name ?? ''}`.trim() || 'A pupil';
  await notifyFormTeachers(
    client,
    studentId,
    'Return to class / PE',
    `${childName} may return to PE/games.`,
    'student_activity_excuse',
    excuseId,
    '/app/facilities/medics?tab=excuses',
  );
  await audit(client, accountId, 'medics.excuse_return', 'student_activity_excuse', excuseId, 'return_to_class');
  return { excuses: await listActivityExcuses(client, accountId) };
}
