import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole } from './school-setup.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export type HomeworkTask = {
  id: string;
  classGroupId: string;
  className: string;
  academicYearId: string;
  title: string;
  body: string;
  dueOn: string;
  published: boolean;
  publishedAt: string | null;
  createdBy: string;
  createdAt: string;
  canManage: boolean;
};

function requireUuid(value: string, field: string): string {
  if (!UUID_RE.test(value)) throw new TenantAccessError('VALIDATION_ERROR', `${field} is invalid`);
  return value;
}

function requireTitle(value: string): string {
  const title = String(value ?? '').trim().slice(0, 160);
  if (title.length < 2) throw new TenantAccessError('VALIDATION_ERROR', 'Title is required');
  return title;
}

function requireDueOn(value: string): string {
  const dueOn = String(value ?? '').trim();
  if (!ISO_DATE.test(dueOn)) {
    throw new TenantAccessError('VALIDATION_ERROR', 'dueOn must be YYYY-MM-DD');
  }
  return dueOn;
}

function requireBody(value: string | undefined): string {
  const raw = String(value ?? '');
  let cleaned = '';
  for (const ch of raw) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 32 && code !== 127) cleaned += ch;
  }
  return cleaned.trim().slice(0, 4000);
}

function isoDate(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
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
     VALUES ($1,$2,$3,'homework_task',$4,$5)`,
    [newId(), accountId, action, entityId, summary],
  );
}

export async function authorisedHomeworkClassIds(
  client: PoolClient,
  accountId: string,
): Promise<{ admin: boolean; classIds: string[] | null }> {
  const admin = await accountHasRole(client, accountId, 'school_admin');
  if (admin) return { admin: true, classIds: null };
  const teacher = await accountHasRole(client, accountId, 'teacher');
  if (!teacher) {
    throw new TenantAccessError('ROLE_REQUIRED', 'school_admin or teacher required');
  }
  const rows = await client.query(
    `SELECT o.class_group_id AS id
     FROM teaching_assignments t
     JOIN class_subject_offerings o ON o.id = t.class_subject_offering_id
     JOIN staff_profiles s ON s.id = t.staff_profile_id
     WHERE s.account_id = $1 AND t.status = 'active'
     UNION
     SELECT f.class_group_id AS id
     FROM form_teacher_assignments f
     JOIN staff_profiles s ON s.id = f.staff_profile_id
     WHERE s.account_id = $1 AND f.status = 'active'`,
    [accountId],
  );
  return { admin: false, classIds: rows.rows.map((r) => String(r.id)) };
}

async function assertCanAuthorClass(
  client: PoolClient,
  accountId: string,
  classGroupId: string,
): Promise<{ admin: boolean }> {
  const scope = await authorisedHomeworkClassIds(client, accountId);
  if (scope.admin) return { admin: true };
  if (!scope.classIds?.includes(classGroupId)) {
    throw new TenantAccessError('HOMEWORK_FORBIDDEN', 'Not assigned to this class');
  }
  return { admin: false };
}

function mapRow(r: Record<string, unknown>, accountId: string, admin: boolean): HomeworkTask {
  const createdBy = String(r.created_by);
  return {
    id: String(r.id),
    classGroupId: String(r.class_group_id),
    className: String(r.class_name ?? ''),
    academicYearId: String(r.academic_year_id),
    title: String(r.title),
    body: String(r.body ?? ''),
    dueOn: isoDate(r.due_on),
    published: r.published_at != null,
    publishedAt: r.published_at ? new Date(String(r.published_at)).toISOString() : null,
    createdBy,
    createdAt: new Date(String(r.created_at)).toISOString(),
    canManage: admin || createdBy === accountId,
  };
}

const SELECT_SQL = `
  SELECT t.id, t.class_group_id, t.academic_year_id, t.title, t.body, t.due_on,
         t.published_at, t.created_by, t.created_at, cg.name AS class_name
  FROM homework_tasks t
  JOIN class_groups cg ON cg.id = t.class_group_id
`;

async function loadOne(
  client: PoolClient,
  accountId: string,
  id: string,
  admin: boolean,
  classIds: string[] | null,
): Promise<HomeworkTask> {
  const params: unknown[] = [id];
  let scope = '';
  if (!admin) {
    params.push(classIds ?? []);
    scope = ` AND t.class_group_id = ANY($${params.length}::uuid[])`;
  }
  const row = await client.query(`${SELECT_SQL} WHERE t.id = $1${scope}`, params);
  if (!row.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Homework not found');
  return mapRow(row.rows[0] as Record<string, unknown>, accountId, admin);
}

export async function listHomeworkTasks(
  client: PoolClient,
  accountId: string,
  filter?: { classGroupId?: string },
): Promise<HomeworkTask[]> {
  const scope = await authorisedHomeworkClassIds(client, accountId);
  const params: unknown[] = [];
  const where: string[] = [];
  if (!scope.admin) {
    params.push(scope.classIds ?? []);
    where.push(`t.class_group_id = ANY($${params.length}::uuid[])`);
  }
  if (filter?.classGroupId) {
    const classGroupId = requireUuid(filter.classGroupId, 'classGroupId');
    if (!scope.admin && !scope.classIds?.includes(classGroupId)) {
      throw new TenantAccessError('HOMEWORK_FORBIDDEN', 'Not assigned to this class');
    }
    params.push(classGroupId);
    where.push(`t.class_group_id = $${params.length}`);
  }
  const sql = `${SELECT_SQL}
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY t.due_on DESC, t.created_at DESC
    LIMIT 100`;
  const rows = await client.query(sql, params);
  return rows.rows.map((r) => mapRow(r as Record<string, unknown>, accountId, scope.admin));
}

export async function getHomeworkTask(
  client: PoolClient,
  accountId: string,
  taskId: string,
): Promise<HomeworkTask> {
  const scope = await authorisedHomeworkClassIds(client, accountId);
  return loadOne(client, accountId, requireUuid(taskId, 'taskId'), scope.admin, scope.classIds);
}

export async function listHomeworkClassOptions(
  client: PoolClient,
  accountId: string,
): Promise<Array<{ classGroupId: string; className: string; academicYearId: string }>> {
  const scope = await authorisedHomeworkClassIds(client, accountId);
  const rows = scope.admin
    ? await client.query(
        `SELECT id, name, academic_year_id FROM class_groups ORDER BY name LIMIT 200`,
      )
    : await client.query(
        `SELECT id, name, academic_year_id FROM class_groups
         WHERE id = ANY($1::uuid[]) ORDER BY name`,
        [scope.classIds ?? []],
      );
  return rows.rows.map((r) => ({
    classGroupId: String(r.id),
    className: String(r.name),
    academicYearId: String(r.academic_year_id),
  }));
}

export async function createHomeworkTask(
  client: PoolClient,
  accountId: string,
  input: {
    classGroupId: string;
    title: string;
    body?: string | undefined;
    dueOn: string;
    publish?: boolean;
  },
): Promise<HomeworkTask> {
  const classGroupId = requireUuid(input.classGroupId, 'classGroupId');
  await assertCanAuthorClass(client, accountId, classGroupId);
  const title = requireTitle(input.title);
  const dueOn = requireDueOn(input.dueOn);
  const body = requireBody(input.body);
  const klass = await client.query(`SELECT id, academic_year_id FROM class_groups WHERE id = $1`, [
    classGroupId,
  ]);
  if (!klass.rows[0]) throw new TenantAccessError('NOT_FOUND', 'Class not found');
  const id = newId();
  const publish = input.publish !== false;
  await client.query(
    `INSERT INTO homework_tasks (
       id, class_group_id, academic_year_id, title, body, due_on, published_at, created_by
     ) VALUES ($1,$2,$3,$4,$5,$6::date, ${publish ? 'now()' : 'NULL'}, $7)`,
    [id, classGroupId, String(klass.rows[0].academic_year_id), title, body, dueOn, accountId],
  );
  await audit(
    client,
    accountId,
    publish ? 'homework.create.publish' : 'homework.create.draft',
    id,
    `${publish ? 'Published' : 'Drafted'} "${title}" for class ${classGroupId} due ${dueOn}`,
  );
  const scope = await authorisedHomeworkClassIds(client, accountId);
  return loadOne(client, accountId, id, scope.admin, scope.classIds);
}

function assertManager(task: HomeworkTask): void {
  if (!task.canManage) {
    throw new TenantAccessError('HOMEWORK_FORBIDDEN', 'Only the author or school admin may change this homework');
  }
}

export async function patchHomeworkTask(
  client: PoolClient,
  accountId: string,
  taskId: string,
  input: { title?: string; body?: string; dueOn?: string },
): Promise<HomeworkTask> {
  const existing = await getHomeworkTask(client, accountId, taskId);
  assertManager(existing);
  const title = input.title === undefined ? existing.title : requireTitle(input.title);
  const body = input.body === undefined ? existing.body : requireBody(input.body);
  const dueOn = input.dueOn === undefined ? existing.dueOn : requireDueOn(input.dueOn);
  await client.query(
    `UPDATE homework_tasks SET title = $2, body = $3, due_on = $4::date WHERE id = $1`,
    [existing.id, title, body, dueOn],
  );
  await audit(client, accountId, 'homework.update', existing.id, `Updated "${title}" due ${dueOn}`);
  return getHomeworkTask(client, accountId, existing.id);
}

export async function publishHomeworkTask(
  client: PoolClient,
  accountId: string,
  taskId: string,
): Promise<HomeworkTask> {
  const existing = await getHomeworkTask(client, accountId, taskId);
  assertManager(existing);
  if (existing.published) {
    throw new TenantAccessError('HOMEWORK_ALREADY_PUBLISHED', 'homework is already published');
  }
  await client.query(`UPDATE homework_tasks SET published_at = now() WHERE id = $1`, [existing.id]);
  await audit(client, accountId, 'homework.publish', existing.id, `Published "${existing.title}"`);
  return getHomeworkTask(client, accountId, existing.id);
}

export async function unpublishHomeworkTask(
  client: PoolClient,
  accountId: string,
  taskId: string,
): Promise<HomeworkTask> {
  const existing = await getHomeworkTask(client, accountId, taskId);
  assertManager(existing);
  if (!existing.published) {
    throw new TenantAccessError('HOMEWORK_NOT_PUBLISHED', 'homework is not published');
  }
  await client.query(`UPDATE homework_tasks SET published_at = NULL WHERE id = $1`, [existing.id]);
  await audit(
    client,
    accountId,
    'homework.unpublish',
    existing.id,
    `Unpublished "${existing.title}" — family board no longer shows it`,
  );
  return getHomeworkTask(client, accountId, existing.id);
}
