import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole, listAccountRoles } from './school-setup.js';
import { staffProfileForAccount } from './staff.js';

export const ANNOUNCEMENT_STATUSES = ['draft', 'published', 'archived'] as const;
export type AnnouncementStatus = (typeof ANNOUNCEMENT_STATUSES)[number];
export const ANNOUNCEMENT_AUDIENCES = [
  'school',
  'staff',
  'students',
  'guardians',
  'class',
] as const;
export type AnnouncementAudience = (typeof ANNOUNCEMENT_AUDIENCES)[number];

/** Engineering default only. OD-26/OD-41 character caps remain OPEN. */
export const ANNOUNCEMENT_TITLE_MAX = 160;
export const ANNOUNCEMENT_BODY_MAX = 8000;

export interface Announcement {
  id: string;
  announcementNumber: string;
  title: string;
  body: string;
  status: AnnouncementStatus;
  audienceType: AnnouncementAudience;
  classGroupId: string | null;
  className: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
  expiresAt: string | null;
  urgent: boolean;
  emailFamilies: boolean;
  showOnWebsite: boolean;
}

export interface AnnouncementViewer {
  accountId: string;
  roles: string[];
  staffProfileId: string | null;
  studentId: string | null;
  guardianId: string | null;
  classGroupIds: string[];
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
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [newId(), accountId, action, 'announcement', entityId, summary],
  );
}

async function requireAdmin(client: PoolClient, accountId: string): Promise<void> {
  if (!(await accountHasRole(client, accountId, 'school_admin'))) {
    throw new TenantAccessError('ANNOUNCEMENT_ADMIN_REQUIRED', 'school_admin required');
  }
}

function isoTs(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function mapAnnouncement(r: Record<string, unknown>): Announcement {
  return {
    id: String(r.id),
    announcementNumber: String(r.announcement_number),
    title: String(r.title),
    body: String(r.body),
    status: r.status as AnnouncementStatus,
    audienceType: r.audience_type as AnnouncementAudience,
    classGroupId: r.class_group_id ? String(r.class_group_id) : null,
    className: r.class_name ? String(r.class_name) : null,
    publishedAt: isoTs(r.published_at),
    archivedAt: isoTs(r.archived_at),
    expiresAt: isoTs(r.expires_at),
    urgent: Boolean(r.urgent),
    emailFamilies: Boolean(r.email_families),
    showOnWebsite: Boolean(r.show_on_website),
  };
}

const SELECT = `SELECT a.id, a.announcement_number, a.title, a.body, a.status, a.audience_type,
        a.class_group_id, a.published_at, a.archived_at, a.expires_at,
        a.urgent, a.email_families, a.show_on_website, c.name AS class_name
     FROM announcements a
    LEFT JOIN class_groups c ON c.id = a.class_group_id`;

async function allocateNumber(client: PoolClient): Promise<string> {
  const yearKey = String(new Date().getUTCFullYear());
  await client.query(
    `INSERT INTO identifier_sequences (kind, year_key, next_value)
     VALUES ('announcement', $1, 1)
     ON CONFLICT (kind, year_key) DO NOTHING`,
    [yearKey],
  );
  const result = await client.query<{ n: number }>(
    `UPDATE identifier_sequences
     SET next_value = next_value + 1
     WHERE kind = 'announcement' AND year_key = $1
     RETURNING next_value - 1 AS n`,
    [yearKey],
  );
  const n = result.rows[0]?.n;
  if (!n)
    throw new TenantAccessError('IDENTIFIER_FAILED', 'Could not allocate announcement number');
  return `ANN-${yearKey}-${String(n).padStart(4, '0')}`;
}

export async function loadAnnouncementViewer(
  client: PoolClient,
  accountId: string,
): Promise<AnnouncementViewer> {
  const roles = await listAccountRoles(client, accountId);
  const staff = await staffProfileForAccount(client, accountId);
  const student = await client.query(`SELECT id FROM student_profiles WHERE account_id = $1`, [
    accountId,
  ]);
  const guardian = await client.query(`SELECT id FROM guardians WHERE account_id = $1`, [
    accountId,
  ]);
  const classIds = new Set<string>();
  if (student.rows[0]) {
    const enrol = await client.query(
      `SELECT class_group_id FROM student_enrolments
       WHERE student_id = $1 AND status = 'enrolled'`,
      [student.rows[0].id],
    );
    for (const row of enrol.rows) classIds.add(String(row.class_group_id));
  }
  if (guardian.rows[0]) {
    const enrol = await client.query(
      `SELECT e.class_group_id
       FROM student_enrolments e
       JOIN student_guardian_links l ON l.student_id = e.student_id
       WHERE l.guardian_id = $1 AND e.status = 'enrolled'`,
      [guardian.rows[0].id],
    );
    for (const row of enrol.rows) classIds.add(String(row.class_group_id));
  }
  if (staff) {
    const form = await client.query(
      `SELECT class_group_id FROM form_teacher_assignments
       WHERE staff_profile_id = $1 AND status = 'active'`,
      [staff.id],
    );
    for (const row of form.rows) classIds.add(String(row.class_group_id));
    const teach = await client.query(
      `SELECT o.class_group_id
       FROM teaching_assignments t
       JOIN class_subject_offerings o ON o.id = t.class_subject_offering_id
       WHERE t.staff_profile_id = $1 AND t.status = 'active'`,
      [staff.id],
    );
    for (const row of teach.rows) classIds.add(String(row.class_group_id));
  }
  return {
    accountId,
    roles,
    staffProfileId: staff?.id ?? null,
    studentId: student.rows[0] ? String(student.rows[0].id) : null,
    guardianId: guardian.rows[0] ? String(guardian.rows[0].id) : null,
    classGroupIds: [...classIds],
  };
}

export function announcementIsExpired(ann: Announcement, now = new Date()): boolean {
  if (!ann.expiresAt) return false;
  return new Date(ann.expiresAt).getTime() <= now.getTime();
}

export function viewerCanSeeAnnouncement(
  viewer: AnnouncementViewer,
  ann: Announcement,
  now = new Date(),
): boolean {
  const isAdmin = viewer.roles.includes('school_admin');
  if (isAdmin) return true;
  if (ann.status !== 'published') return false;
  if (announcementIsExpired(ann, now)) return false;
  switch (ann.audienceType) {
    case 'school':
      return true;
    case 'staff':
      return Boolean(viewer.staffProfileId) || viewer.roles.includes('teacher');
    case 'students':
      return Boolean(viewer.studentId);
    case 'guardians':
      return Boolean(viewer.guardianId);
    case 'class':
      return Boolean(ann.classGroupId && viewer.classGroupIds.includes(ann.classGroupId));
    default:
      return false;
  }
}

async function requireClass(client: PoolClient, classGroupId: string): Promise<void> {
  const row = await client.query(`SELECT id FROM class_groups WHERE id = $1`, [classGroupId]);
  if (!row.rows[0]) throw new TenantAccessError('CLASS_NOT_FOUND', 'class not found');
}

function normalizeWrite(input: {
  title: string;
  body: string;
  audienceType: AnnouncementAudience;
  classGroupId?: string | null | undefined;
  expiresAt?: string | null | undefined;
}): {
  title: string;
  body: string;
  audienceType: AnnouncementAudience;
  classGroupId: string | null;
  expiresAt: string | null;
} {
  const title = input.title.trim();
  const body = input.body.trim();
  if (!title || title.length > ANNOUNCEMENT_TITLE_MAX) {
    throw new TenantAccessError('ANNOUNCEMENT_INVALID', 'title is required');
  }
  if (!body || body.length > ANNOUNCEMENT_BODY_MAX) {
    throw new TenantAccessError('ANNOUNCEMENT_INVALID', 'body is required');
  }
  if (!ANNOUNCEMENT_AUDIENCES.includes(input.audienceType)) {
    throw new TenantAccessError('ANNOUNCEMENT_INVALID', 'invalid audience');
  }
  const classGroupId = input.audienceType === 'class' ? (input.classGroupId ?? null) : null;
  if (input.audienceType === 'class' && !classGroupId) {
    throw new TenantAccessError('ANNOUNCEMENT_INVALID', 'class announcements require a class');
  }
  if (input.audienceType !== 'class' && input.classGroupId) {
    throw new TenantAccessError(
      'ANNOUNCEMENT_INVALID',
      'classGroupId is only valid for class audience',
    );
  }
  return {
    title,
    body,
    audienceType: input.audienceType,
    classGroupId,
    expiresAt: input.expiresAt ?? null,
  };
}

export async function listAnnouncements(
  client: PoolClient,
  accountId: string,
  filter?: { q?: string | undefined; status?: AnnouncementStatus | undefined },
): Promise<Announcement[]> {
  const viewer = await loadAnnouncementViewer(client, accountId);
  const params: unknown[] = [];
  const where: string[] = [];
  if (filter?.q?.trim()) {
    params.push(`%${filter.q.trim().replace(/[%_]/g, '')}%`);
    where.push(
      `(a.title ILIKE $${params.length} OR a.announcement_number ILIKE $${params.length})`,
    );
  }
  if (filter?.status && viewer.roles.includes('school_admin')) {
    params.push(filter.status);
    where.push(`a.status = $${params.length}`);
  }
  const sql = `${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY a.created_at DESC`;
  const result = await client.query(sql, params);
  return result.rows
    .map((r) => mapAnnouncement(r as Record<string, unknown>))
    .filter((ann) => viewerCanSeeAnnouncement(viewer, ann));
}

export async function getAnnouncement(
  client: PoolClient,
  accountId: string,
  announcementId: string,
): Promise<Announcement> {
  const viewer = await loadAnnouncementViewer(client, accountId);
  const result = await client.query(`${SELECT} WHERE a.id = $1`, [announcementId]);
  if (!result.rows[0])
    throw new TenantAccessError('ANNOUNCEMENT_NOT_FOUND', 'announcement not found');
  const ann = mapAnnouncement(result.rows[0] as Record<string, unknown>);
  if (!viewerCanSeeAnnouncement(viewer, ann)) {
    throw new TenantAccessError('ANNOUNCEMENT_NOT_FOUND', 'announcement not found');
  }
  return ann;
}

export async function createAnnouncementDraft(
  client: PoolClient,
  accountId: string,
  input: {
    title: string;
    body: string;
    audienceType: AnnouncementAudience;
    classGroupId?: string | null | undefined;
    expiresAt?: string | null | undefined;
    urgent?: boolean | undefined;
    emailFamilies?: boolean | undefined;
    showOnWebsite?: boolean | undefined;
  },
): Promise<Announcement> {
  await requireAdmin(client, accountId);
  const data = normalizeWrite(input);
  if (data.classGroupId) await requireClass(client, data.classGroupId);
  const id = newId();
  const number = await allocateNumber(client);
  await client.query(
    `INSERT INTO announcements (
       id, announcement_number, title, body, status, audience_type, class_group_id, expires_at, created_by,
       urgent, email_families, show_on_website
     ) VALUES ($1,$2,$3,$4,'draft',$5,$6,$7,$8,$9,$10,$11)`,
    [
      id,
      number,
      data.title,
      data.body,
      data.audienceType,
      data.classGroupId,
      data.expiresAt,
      accountId,
      Boolean(input.urgent),
      Boolean(input.emailFamilies),
      Boolean(input.showOnWebsite),
    ],
  );
  await audit(client, accountId, 'announcement.create', id, `created draft ${number}`);
  return getAnnouncement(client, accountId, id);
}

export async function updateAnnouncementDraft(
  client: PoolClient,
  accountId: string,
  announcementId: string,
  input: {
    title?: string | undefined;
    body?: string | undefined;
    audienceType?: AnnouncementAudience | undefined;
    classGroupId?: string | null | undefined;
    expiresAt?: string | null | undefined;
    urgent?: boolean | undefined;
    emailFamilies?: boolean | undefined;
    showOnWebsite?: boolean | undefined;
  },
): Promise<Announcement> {
  await requireAdmin(client, accountId);
  const existing = await getAnnouncement(client, accountId, announcementId);
  if (existing.status !== 'draft') {
    throw new TenantAccessError('ANNOUNCEMENT_NOT_DRAFT', 'only drafts can be edited');
  }
  const data = normalizeWrite({
    title: input.title ?? existing.title,
    body: input.body ?? existing.body,
    audienceType: input.audienceType ?? existing.audienceType,
    classGroupId: input.classGroupId === undefined ? existing.classGroupId : input.classGroupId,
    expiresAt: input.expiresAt === undefined ? existing.expiresAt : input.expiresAt,
  });
  if (data.classGroupId) await requireClass(client, data.classGroupId);
  await client.query(
    `UPDATE announcements
     SET title = $2, body = $3, audience_type = $4, class_group_id = $5, expires_at = $6,
         urgent = $7, email_families = $8, show_on_website = $9, updated_at = now()
     WHERE id = $1`,
    [
      announcementId,
      data.title,
      data.body,
      data.audienceType,
      data.classGroupId,
      data.expiresAt,
      input.urgent ?? existing.urgent,
      input.emailFamilies ?? existing.emailFamilies,
      input.showOnWebsite ?? existing.showOnWebsite,
    ],
  );
  await audit(
    client,
    accountId,
    'announcement.update',
    announcementId,
    `updated draft ${existing.announcementNumber}`,
  );
  return getAnnouncement(client, accountId, announcementId);
}

export async function publishAnnouncement(
  client: PoolClient,
  accountId: string,
  announcementId: string,
): Promise<Announcement> {
  await requireAdmin(client, accountId);
  const existing = await getAnnouncement(client, accountId, announcementId);
  if (existing.status !== 'draft') {
    throw new TenantAccessError('ANNOUNCEMENT_NOT_DRAFT', 'only drafts can be published');
  }
  await client.query(
    `UPDATE announcements
     SET status = 'published', published_at = now(), updated_at = now()
     WHERE id = $1`,
    [announcementId],
  );
  await audit(
    client,
    accountId,
    'announcement.publish',
    announcementId,
    `published ${existing.announcementNumber} to ${existing.audienceType}`,
  );
  return getAnnouncement(client, accountId, announcementId);
}

export async function archiveAnnouncement(
  client: PoolClient,
  accountId: string,
  announcementId: string,
): Promise<Announcement> {
  await requireAdmin(client, accountId);
  const existing = await getAnnouncement(client, accountId, announcementId);
  if (existing.status === 'archived') return existing;
  await client.query(
    `UPDATE announcements
     SET status = 'archived', archived_at = now(), updated_at = now()
     WHERE id = $1`,
    [announcementId],
  );
  await audit(
    client,
    accountId,
    'announcement.archive',
    announcementId,
    `archived ${existing.announcementNumber}`,
  );
  return getAnnouncement(client, accountId, announcementId);
}

export async function listGuardianEmailsForAnnouncement(client: PoolClient): Promise<string[]> {
  const rows = await client.query<{ email: string }>(
    `SELECT DISTINCT lower(trim(g.email)) AS email
     FROM guardians g
     JOIN school_accounts a ON a.id = g.account_id
     WHERE a.status = 'active'
       AND g.email IS NOT NULL
       AND position('@' in g.email) > 1`,
  );
  return rows.rows.map((r) => r.email).filter(Boolean);
}
