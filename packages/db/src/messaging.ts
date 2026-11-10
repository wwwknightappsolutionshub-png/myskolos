import type { PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { accountHasRole, listAccountRoles } from './school-setup.js';
import { loadAnnouncementViewer } from './announcements.js';
import { getSchoolControlSettings } from './school-control.js';
import { enqueuePushOutbox } from './push.js';
import { planNotificationDelivery } from './quiet-hours.js';

export type ChatThreadKind = 'direct' | 'support' | 'class_notice';
export type NotifyAudience = 'staff' | 'guardians' | 'students' | 'school' | 'class';
export type InAppNotificationKind =
  | 'chat_message'
  | 'school_broadcast'
  | 'platform_broadcast'
  | 'system'
  | 'transport'
  | 'hostel'
  | 'medics';

export type ChatThreadSummary = {
  id: string;
  subject: string;
  threadKind: ChatThreadKind;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  participantIds: string[];
  lastMessagePreview: string | null;
};

export type ChatMessage = {
  id: string;
  threadId: string;
  senderAccountId: string;
  body: string;
  createdAt: string;
};

export type MessagingDestination = {
  key: string;
  label: string;
  kind: 'office' | 'account';
  accountId: string | null;
  roleLabel: string;
};

export type InAppNotification = {
  id: string;
  accountId: string;
  kind: InAppNotificationKind;
  title: string;
  body: string;
  href: string | null;
  sourceType: string | null;
  sourceId: string | null;
  readAt: string | null;
  createdAt: string;
  status: 'deferred' | 'available' | 'failed';
  availableAt: string;
  quietHoursApplied: boolean;
  urgentBypass: boolean;
};

function mapThread(
  r: Record<string, unknown>,
  participantIds: string[],
  lastMessagePreview: string | null,
): ChatThreadSummary {
  return {
    id: String(r.id),
    subject: String(r.subject),
    threadKind: String(r.thread_kind) as ChatThreadKind,
    createdBy: String(r.created_by),
    createdAt: new Date(String(r.created_at)).toISOString(),
    updatedAt: new Date(String(r.updated_at)).toISOString(),
    participantIds,
    lastMessagePreview,
  };
}

function mapMessage(r: Record<string, unknown>): ChatMessage {
  return {
    id: String(r.id),
    threadId: String(r.thread_id),
    senderAccountId: String(r.sender_account_id),
    body: String(r.body),
    createdAt: new Date(String(r.created_at)).toISOString(),
  };
}

function mapNotification(r: Record<string, unknown>): InAppNotification {
  return {
    id: String(r.id),
    accountId: String(r.account_id),
    kind: String(r.kind) as InAppNotificationKind,
    title: String(r.title),
    body: String(r.body),
    href: r.href == null ? null : String(r.href),
    sourceType: r.source_type == null ? null : String(r.source_type),
    sourceId: r.source_id == null ? null : String(r.source_id),
    readAt: r.read_at == null ? null : new Date(String(r.read_at)).toISOString(),
    createdAt: new Date(String(r.created_at)).toISOString(),
    status: (r.status as InAppNotification['status']) || 'available',
    availableAt: new Date(String(r.available_at ?? r.created_at)).toISOString(),
    quietHoursApplied: Boolean(r.quiet_hours_applied),
    urgentBypass: Boolean(r.urgent_bypass),
  };
}

async function assertActiveAccount(client: PoolClient, accountId: string): Promise<void> {
  const row = await client.query(
    `SELECT id FROM school_accounts WHERE id = $1 AND status = 'active'`,
    [accountId],
  );
  if (!row.rows[0]) {
    throw new TenantAccessError('ACCOUNT_NOT_FOUND', 'account not found or inactive');
  }
}

async function teacherMayContactStudent(
  client: PoolClient,
  teacherAccountId: string,
  studentAccountId: string,
): Promise<boolean> {
  const viewer = await loadAnnouncementViewer(client, teacherAccountId);
  if (!viewer.staffProfileId) return false;
  const student = await client.query(
    `SELECT id FROM student_profiles WHERE account_id = $1`,
    [studentAccountId],
  );
  if (!student.rows[0]) return false;
  const enrol = await client.query(
    `SELECT class_group_id FROM student_enrolments
     WHERE student_id = $1 AND status = 'enrolled'`,
    [student.rows[0].id],
  );
  return enrol.rows.some((r) => viewer.classGroupIds.includes(String(r.class_group_id)));
}

async function teacherMayContactGuardian(
  client: PoolClient,
  teacherAccountId: string,
  guardianAccountId: string,
): Promise<boolean> {
  const viewer = await loadAnnouncementViewer(client, teacherAccountId);
  if (!viewer.staffProfileId) return false;
  const g = await client.query(`SELECT id FROM guardians WHERE account_id = $1`, [
    guardianAccountId,
  ]);
  if (!g.rows[0]) return false;
  const links = await client.query(
    `SELECT e.class_group_id
     FROM student_guardian_links l
     JOIN student_enrolments e ON e.student_id = l.student_id AND e.status = 'enrolled'
     WHERE l.guardian_id = $1`,
    [g.rows[0].id],
  );
  return links.rows.some((r) => viewer.classGroupIds.includes(String(r.class_group_id)));
}

/** Nursery (KG) and primary — Control Centre “Head teacher”. */
export function educationStageAllowsHeadTeacher(stage: string): boolean {
  const s = stage.toUpperCase();
  return s === 'KG' || s === 'PRIMARY';
}

/** JSS and SSS — Control Centre “Principal”. */
export function educationStageAllowsPrincipal(stage: string): boolean {
  const s = stage.toUpperCase();
  return s === 'JSS' || s === 'SSS';
}

async function activeIdsAmong(client: PoolClient, ids: string[]): Promise<string[]> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return [];
  const rows = await client.query<{ id: string }>(
    `SELECT id FROM school_accounts WHERE status = 'active' AND id = ANY($1::uuid[])`,
    [unique],
  );
  return rows.rows.map((r) => String(r.id));
}

async function schoolAdminAccountIds(client: PoolClient): Promise<string[]> {
  const rows = await client.query<{ id: string }>(
    `SELECT a.id FROM school_accounts a
     JOIN account_roles r ON r.account_id = a.id AND r.role_id = 'school_admin'
     WHERE a.status = 'active'`,
  );
  return rows.rows.map((r) => String(r.id));
}

/** Inbox officers, or owner/admins when none are appointed. */
export async function officeHandlerAccountIds(client: PoolClient): Promise<string[]> {
  const settings = await getSchoolControlSettings(client);
  const appointed = await activeIdsAmong(client, settings.inboxOfficerAccountIds);
  if (appointed.length > 0) return appointed;
  return schoolAdminAccountIds(client);
}

async function guardianLinkedStages(
  client: PoolClient,
  guardianAccountId: string,
): Promise<{ headTeacher: boolean; principal: boolean }> {
  const rows = await client.query<{ education_stage: string }>(
    `SELECT DISTINCT g.education_stage
     FROM guardians gu
     JOIN student_guardian_links l ON l.guardian_id = gu.id
     JOIN student_enrolments e ON e.student_id = l.student_id AND e.status = 'enrolled'
     JOIN class_groups c ON c.id = e.class_group_id
     JOIN grade_levels g ON g.id = c.grade_level_id
     WHERE gu.account_id = $1`,
    [guardianAccountId],
  );
  let headTeacher = false;
  let principal = false;
  for (const row of rows.rows) {
    const stage = String(row.education_stage);
    if (educationStageAllowsHeadTeacher(stage)) headTeacher = true;
    if (educationStageAllowsPrincipal(stage)) principal = true;
  }
  return { headTeacher, principal };
}

/**
 * Who may start a school-local chat with whom (Target A).
 * Fail-closed: unknown pairs denied.
 */
export async function assertMayStartChat(
  client: PoolClient,
  initiatorId: string,
  peerId: string,
): Promise<void> {
  if (initiatorId === peerId) {
    throw new TenantAccessError('CHAT_INVALID', 'cannot chat with yourself');
  }
  await assertActiveAccount(client, initiatorId);
  await assertActiveAccount(client, peerId);

  const initRoles = await listAccountRoles(client, initiatorId);
  const peerRoles = await listAccountRoles(client, peerId);
  const initAdmin = initRoles.includes('school_admin');
  const peerAdmin = peerRoles.includes('school_admin');
  const initTeacher = initRoles.includes('teacher');
  const peerTeacher = peerRoles.includes('teacher');
  const peerStudent = peerRoles.includes('student');
  const peerParent = peerRoles.includes('parent');
  const initParent = initRoles.includes('parent');
  const initStudent = initRoles.includes('student');
  const peerBursar = peerRoles.includes('bursar');

  if (initAdmin) return;
  if (initTeacher && peerAdmin) return;
  if (initTeacher && peerStudent && (await teacherMayContactStudent(client, initiatorId, peerId))) {
    return;
  }
  if (initTeacher && peerParent && (await teacherMayContactGuardian(client, initiatorId, peerId))) {
    return;
  }
  if (initParent && peerAdmin) return;
  if (initParent && peerBursar) return;
  if (initParent && peerTeacher) {
    const ok = await teacherMayContactGuardian(client, peerId, initiatorId);
    if (ok) return;
  }
  if (initParent) {
    const settings = await getSchoolControlSettings(client);
    const stages = await guardianLinkedStages(client, initiatorId);
    const principals = await activeIdsAmong(client, settings.principalAccountIds);
    const heads = await activeIdsAmong(client, settings.headTeacherAccountIds);
    if (stages.principal && principals.includes(peerId)) return;
    if (stages.headTeacher && heads.includes(peerId)) return;
    const handlers = await officeHandlerAccountIds(client);
    if (handlers.includes(peerId)) return;
  }
  const handlers = await officeHandlerAccountIds(client);
  if (handlers.includes(initiatorId) && peerParent) return;
  if (initStudent && peerAdmin) return;
  if (initStudent && peerTeacher) {
    const ok = await teacherMayContactStudent(client, peerId, initiatorId);
    if (ok) return;
  }
  if (initTeacher && peerTeacher) return;

  throw new TenantAccessError('CHAT_FORBIDDEN', 'not allowed to start this chat');
}

export async function assertMayStartOfficeThread(
  client: PoolClient,
  initiatorId: string,
): Promise<string[]> {
  await assertActiveAccount(client, initiatorId);
  const roles = await listAccountRoles(client, initiatorId);
  if (!roles.includes('parent')) {
    throw new TenantAccessError('CHAT_FORBIDDEN', 'only a parent can write to the school office');
  }
  const handlers = (await officeHandlerAccountIds(client)).filter((id) => id !== initiatorId);
  if (handlers.length === 0) {
    throw new TenantAccessError('CHAT_FORBIDDEN', 'no one is appointed to the school office');
  }
  return handlers;
}

export async function createChatThread(
  client: PoolClient,
  initiatorId: string,
  input: {
    subject: string;
    peerAccountId?: string | undefined;
    destination?: 'account' | 'office' | undefined;
    threadKind?: ChatThreadKind | undefined;
  },
): Promise<ChatThreadSummary> {
  const subject = input.subject.trim();
  if (!subject) throw new TenantAccessError('CHAT_INVALID', 'subject required');
  const office = input.destination === 'office';
  const peers = office
    ? await assertMayStartOfficeThread(client, initiatorId)
    : [String(input.peerAccountId ?? '')];
  if (!office) {
    if (!input.peerAccountId) throw new TenantAccessError('CHAT_INVALID', 'peer required');
    await assertMayStartChat(client, initiatorId, input.peerAccountId);
  }

  const participants = [...new Set([initiatorId, ...peers])];
  if (participants.length < 2) {
    throw new TenantAccessError('CHAT_INVALID', 'chat needs another person');
  }

  const id = newId();
  const kind: ChatThreadKind = office ? 'support' : (input.threadKind ?? 'direct');
  await client.query(
    `INSERT INTO chat_threads (id, subject, thread_kind, created_by)
     VALUES ($1, $2, $3, $4)`,
    [id, subject, kind, initiatorId],
  );
  for (const accountId of participants) {
    await client.query(`INSERT INTO chat_thread_participants (thread_id, account_id) VALUES ($1, $2)`, [
      id,
      accountId,
    ]);
  }
  return getChatThread(client, initiatorId, id);
}

async function destinationRow(
  key: string,
  label: string,
  kind: MessagingDestination['kind'],
  accountId: string | null,
  roleLabel: string,
): Promise<MessagingDestination> {
  return { key, label, kind, accountId, roleLabel };
}

export async function listMessagingDirectory(
  client: PoolClient,
  accountId: string,
): Promise<MessagingDestination[]> {
  await assertActiveAccount(client, accountId);
  const roles = await listAccountRoles(client, accountId);
  const out: MessagingDestination[] = [];
  const seen = new Set<string>();

  function push(row: MessagingDestination) {
    if (seen.has(row.key)) return;
    seen.add(row.key);
    out.push(row);
  }

  const nameOf = async (id: string): Promise<string> => {
    const row = await client.query<{ display_name: string }>(
      `SELECT display_name FROM school_accounts WHERE id = $1`,
      [id],
    );
    return row.rows[0] ? String(row.rows[0].display_name) : 'Staff';
  };

  if (roles.includes('parent')) {
    push(await destinationRow('office', 'School office', 'office', null, 'Office'));
    const settings = await getSchoolControlSettings(client);
    const stages = await guardianLinkedStages(client, accountId);
    if (stages.principal) {
      for (const id of await activeIdsAmong(client, settings.principalAccountIds)) {
        if (id === accountId) continue;
        push(
          await destinationRow(
            `account:${id}`,
            await nameOf(id),
            'account',
            id,
            'Principal',
          ),
        );
      }
    }
    if (stages.headTeacher) {
      for (const id of await activeIdsAmong(client, settings.headTeacherAccountIds)) {
        if (id === accountId) continue;
        push(
          await destinationRow(
            `account:${id}`,
            await nameOf(id),
            'account',
            id,
            'Head teacher',
          ),
        );
      }
    }
    const admins = await schoolAdminAccountIds(client);
    for (const id of admins) {
      if (id === accountId) continue;
      push(await destinationRow(`account:${id}`, await nameOf(id), 'account', id, 'School admin'));
    }
    const bursars = await client.query<{ id: string; display_name: string }>(
      `SELECT a.id, a.display_name FROM school_accounts a
       JOIN account_roles r ON r.account_id = a.id AND r.role_id = 'bursar'
       WHERE a.status = 'active'`,
    );
    for (const row of bursars.rows) {
      const id = String(row.id);
      if (id === accountId) continue;
      push(await destinationRow(`account:${id}`, String(row.display_name), 'account', id, 'Bursar'));
    }
    const teachers = await client.query<{ id: string; display_name: string }>(
      `SELECT DISTINCT a.id, a.display_name
       FROM guardians gu
       JOIN student_guardian_links l ON l.guardian_id = gu.id
       JOIN student_enrolments e ON e.student_id = l.student_id AND e.status = 'enrolled'
       JOIN staff_profiles sp ON sp.account_id IS NOT NULL
       JOIN school_accounts a ON a.id = sp.account_id AND a.status = 'active'
       WHERE gu.account_id = $1
         AND (
           EXISTS (
             SELECT 1 FROM form_teacher_assignments f
             WHERE f.staff_profile_id = sp.id AND f.class_group_id = e.class_group_id AND f.status = 'active'
           )
           OR EXISTS (
             SELECT 1 FROM teaching_assignments t
             JOIN class_subject_offerings o ON o.id = t.class_subject_offering_id
             WHERE t.staff_profile_id = sp.id AND o.class_group_id = e.class_group_id AND t.status = 'active'
           )
         )`,
      [accountId],
    );
    for (const row of teachers.rows) {
      const id = String(row.id);
      if (id === accountId) continue;
      push(
        await destinationRow(`account:${id}`, String(row.display_name), 'account', id, 'Teacher'),
      );
    }
  }

  const handlers = await officeHandlerAccountIds(client);
  if (handlers.includes(accountId) || roles.includes('school_admin')) {
    const parents = await client.query<{ id: string; display_name: string }>(
      `SELECT a.id, a.display_name FROM school_accounts a
       JOIN account_roles r ON r.account_id = a.id AND r.role_id = 'parent'
       WHERE a.status = 'active'
       ORDER BY a.display_name
       LIMIT 200`,
    );
    for (const row of parents.rows) {
      const id = String(row.id);
      if (id === accountId) continue;
      push(await destinationRow(`account:${id}`, String(row.display_name), 'account', id, 'Parent'));
    }
  }

  if (roles.includes('school_admin')) {
    const others = await client.query<{ id: string; display_name: string; roles: string }>(
      `SELECT a.id, a.display_name,
              coalesce((SELECT string_agg(r.role_id, ',') FROM account_roles r WHERE r.account_id = a.id), '') AS roles
       FROM school_accounts a
       WHERE a.status = 'active' AND a.id <> $1
       ORDER BY a.display_name
       LIMIT 200`,
      [accountId],
    );
    for (const row of others.rows) {
      const id = String(row.id);
      push(
        await destinationRow(
          `account:${id}`,
          String(row.display_name),
          'account',
          id,
          String(row.roles) || 'User',
        ),
      );
    }
  }

  return out;
}

export async function listChatThreads(
  client: PoolClient,
  accountId: string,
): Promise<ChatThreadSummary[]> {
  const rows = await client.query(
    `SELECT t.*
     FROM chat_threads t
     JOIN chat_thread_participants p ON p.thread_id = t.id
     WHERE p.account_id = $1
     ORDER BY t.updated_at DESC
     LIMIT 100`,
    [accountId],
  );
  const out: ChatThreadSummary[] = [];
  for (const r of rows.rows) {
    out.push(await hydrateThread(client, r as Record<string, unknown>));
  }
  return out;
}

async function hydrateThread(
  client: PoolClient,
  r: Record<string, unknown>,
): Promise<ChatThreadSummary> {
  const parts = await client.query(
    `SELECT account_id FROM chat_thread_participants WHERE thread_id = $1`,
    [r.id],
  );
  const last = await client.query(
    `SELECT body FROM chat_messages WHERE thread_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [r.id],
  );
  return mapThread(
    r,
    parts.rows.map((p) => String(p.account_id)),
    last.rows[0] ? String(last.rows[0].body).slice(0, 160) : null,
  );
}

export async function getChatThread(
  client: PoolClient,
  accountId: string,
  threadId: string,
): Promise<ChatThreadSummary> {
  const row = await client.query(
    `SELECT t.*
     FROM chat_threads t
     JOIN chat_thread_participants p ON p.thread_id = t.id
     WHERE t.id = $1 AND p.account_id = $2`,
    [threadId, accountId],
  );
  if (!row.rows[0]) throw new TenantAccessError('CHAT_NOT_FOUND', 'thread not found');
  return hydrateThread(client, row.rows[0] as Record<string, unknown>);
}

export async function listChatMessages(
  client: PoolClient,
  accountId: string,
  threadId: string,
): Promise<ChatMessage[]> {
  await getChatThread(client, accountId, threadId);
  const rows = await client.query(
    `SELECT * FROM chat_messages WHERE thread_id = $1 ORDER BY created_at ASC LIMIT 500`,
    [threadId],
  );
  return rows.rows.map((r) => mapMessage(r as Record<string, unknown>));
}

export async function postChatMessage(
  client: PoolClient,
  accountId: string,
  threadId: string,
  bodyRaw: string,
): Promise<ChatMessage> {
  const body = bodyRaw.trim();
  if (!body) throw new TenantAccessError('CHAT_INVALID', 'message body required');
  const thread = await getChatThread(client, accountId, threadId);
  const id = newId();
  await client.query(
    `INSERT INTO chat_messages (id, thread_id, sender_account_id, body)
     VALUES ($1, $2, $3, $4)`,
    [id, threadId, accountId, body],
  );
  await client.query(`UPDATE chat_threads SET updated_at = now() WHERE id = $1`, [threadId]);

  const peers = thread.participantIds.filter((p) => p !== accountId);
  for (const peer of peers) {
    await createInAppNotification(client, {
      accountId: peer,
      kind: 'chat_message',
      title: thread.subject,
      body: body.slice(0, 280),
      href: `/app/messages?thread=${threadId}`,
      sourceType: 'chat_thread',
      sourceId: threadId,
    });
  }

  const row = await client.query(`SELECT * FROM chat_messages WHERE id = $1`, [id]);
  return mapMessage(row.rows[0] as Record<string, unknown>);
}

export async function createInAppNotification(
  client: PoolClient,
  input: {
    accountId: string;
    kind: InAppNotificationKind;
    title: string;
    body: string;
    href?: string | null;
    sourceType?: string | null;
    sourceId?: string | null;
    urgent?: boolean;
    actorId?: string | null;
    now?: Date;
  },
): Promise<InAppNotification> {
  const id = newId();
  const plan = await planNotificationDelivery(client, input.accountId, {
    urgent: Boolean(input.urgent),
    ...(input.now ? { now: input.now } : {}),
  });
  await client.query(
    `INSERT INTO in_app_notifications
       (id, account_id, kind, title, body, href, source_type, source_id,
        status, available_at, quiet_hours_applied, urgent_bypass, released_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [
      id,
      input.accountId,
      input.kind,
      input.title.trim(),
      input.body.trim(),
      input.href ?? null,
      input.sourceType ?? null,
      input.sourceId ?? null,
      plan.status,
      plan.availableAt.toISOString(),
      plan.quietHoursApplied,
      plan.urgentBypass,
      plan.status === 'available' ? plan.availableAt.toISOString() : null,
    ],
  );
  if (plan.urgentBypass && input.actorId) {
    await client.query(
      `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
       VALUES ($1,$2,'quiet_hours.urgent_bypass','in_app_notifications',$3,$4)`,
      [newId(), input.actorId, id, `urgent bypass for ${input.kind}`],
    );
  }
  const row = await client.query(`SELECT * FROM in_app_notifications WHERE id = $1`, [id]);
  if (plan.status === 'available') {
    await enqueuePushOutbox(client, { accountId: input.accountId, kind: input.kind });
  }
  return mapNotification(row.rows[0] as Record<string, unknown>);
}

async function resolveAudienceAccountIds(
  client: PoolClient,
  audience: NotifyAudience,
  classGroupId?: string | null,
): Promise<string[]> {
  if (audience === 'class') {
    if (!classGroupId) {
      throw new TenantAccessError('NOTIFY_INVALID', 'class notifications require a class');
    }
    const rows = await client.query(
      `SELECT DISTINCT a.id
       FROM school_accounts a
       JOIN student_profiles sp ON sp.account_id = a.id
       JOIN student_enrolments e ON e.student_id = sp.id AND e.status = 'enrolled'
       WHERE e.class_group_id = $1 AND a.status = 'active'`,
      [classGroupId],
    );
    return rows.rows.map((r) => String(r.id));
  }
  if (audience === 'staff') {
    const rows = await client.query(
      `SELECT DISTINCT a.id
       FROM school_accounts a
       JOIN account_roles r ON r.account_id = a.id
       WHERE a.status = 'active' AND r.role_id IN ('teacher', 'school_admin')`,
    );
    return rows.rows.map((r) => String(r.id));
  }
  if (audience === 'guardians') {
    const rows = await client.query(
      `SELECT DISTINCT a.id
       FROM school_accounts a
       JOIN guardians g ON g.account_id = a.id
       WHERE a.status = 'active'`,
    );
    return rows.rows.map((r) => String(r.id));
  }
  if (audience === 'students') {
    const rows = await client.query(
      `SELECT DISTINCT a.id
       FROM school_accounts a
       JOIN student_profiles sp ON sp.account_id = a.id
       WHERE a.status = 'active'`,
    );
    return rows.rows.map((r) => String(r.id));
  }
  // school
  const rows = await client.query(
    `SELECT id FROM school_accounts WHERE status = 'active'`,
  );
  return rows.rows.map((r) => String(r.id));
}

/**
 * School push-shaped notification: in-app inbox only (no FCM/APNs vendor).
 * Owner → teachers/parents; teacher → students (class-scoped).
 */
export async function broadcastSchoolNotification(
  client: PoolClient,
  actorId: string,
  input: {
    title: string;
    body: string;
    audience: NotifyAudience;
    classGroupId?: string | null | undefined;
    href?: string | null | undefined;
    sourceType?: string | null | undefined;
    sourceId?: string | null | undefined;
    urgent?: boolean | undefined;
  },
): Promise<{ recipientCount: number; notificationIds: string[] }> {
  const title = input.title.trim();
  const body = input.body.trim();
  if (!title || !body) throw new TenantAccessError('NOTIFY_INVALID', 'title and body required');

  const isAdmin = await accountHasRole(client, actorId, 'school_admin');
  const isTeacher = await accountHasRole(client, actorId, 'teacher');

  let audience = input.audience;
  const classGroupId = input.classGroupId ?? null;

  if (input.urgent && !isAdmin) {
    throw new TenantAccessError(
      'QUIET_HOURS_URGENT_FORBIDDEN',
      'only school_admin may send an urgent notification that skips quiet hours',
    );
  }

  if (isAdmin) {
    // owner/admin may notify any school audience
  } else if (isTeacher) {
    // Teacher → students only, always class-scoped (fail-closed).
    if (audience !== 'students' && audience !== 'class') {
      throw new TenantAccessError(
        'NOTIFY_FORBIDDEN',
        'teachers may only notify students in a class they teach',
      );
    }
    if (!classGroupId) {
      throw new TenantAccessError(
        'NOTIFY_INVALID',
        'teachers must target a class when notifying students',
      );
    }
    const viewer = await loadAnnouncementViewer(client, actorId);
    if (!viewer.classGroupIds.includes(classGroupId)) {
      throw new TenantAccessError('NOTIFY_FORBIDDEN', 'class outside teaching scope');
    }
    audience = 'class';
  } else {
    throw new TenantAccessError('NOTIFY_FORBIDDEN', 'not allowed to broadcast');
  }

  const recipients = await resolveAudienceAccountIds(client, audience, classGroupId);
  const filtered = recipients.filter((id) => id !== actorId);
  const notificationIds: string[] = [];
  for (const accountId of filtered) {
    const n = await createInAppNotification(client, {
      accountId,
      kind: 'school_broadcast',
      title,
      body,
      href: input.href ?? '/app/notifications',
      sourceType: input.sourceType ?? 'school_broadcast',
      sourceId: input.sourceId ?? actorId,
      urgent: Boolean(input.urgent),
      actorId,
    });
    notificationIds.push(n.id);
  }
  return { recipientCount: notificationIds.length, notificationIds };
}

export async function listInAppNotifications(
  client: PoolClient,
  accountId: string,
  opts?: { unreadOnly?: boolean; limit?: number },
): Promise<InAppNotification[]> {
  const limit = Math.min(Math.max(opts?.limit ?? 50, 1), 200);
  const rows = await client.query(
    `SELECT * FROM in_app_notifications
     WHERE account_id = $1
       AND status = 'available'
       AND available_at <= now()
       AND ($2::boolean IS FALSE OR read_at IS NULL)
     ORDER BY created_at DESC
     LIMIT $3`,
    [accountId, Boolean(opts?.unreadOnly), limit],
  );
  return rows.rows.map((r) => mapNotification(r as Record<string, unknown>));
}

export async function markNotificationRead(
  client: PoolClient,
  accountId: string,
  notificationId: string,
): Promise<InAppNotification> {
  const row = await client.query(
    `UPDATE in_app_notifications
     SET read_at = COALESCE(read_at, now())
     WHERE id = $1 AND account_id = $2
     RETURNING *`,
    [notificationId, accountId],
  );
  if (!row.rows[0]) throw new TenantAccessError('NOTIFY_NOT_FOUND', 'notification not found');
  return mapNotification(row.rows[0] as Record<string, unknown>);
}

export async function markAllNotificationsRead(
  client: PoolClient,
  accountId: string,
): Promise<number> {
  const row = await client.query(
    `UPDATE in_app_notifications
     SET read_at = now()
     WHERE account_id = $1 AND read_at IS NULL`,
    [accountId],
  );
  return row.rowCount ?? 0;
}

export async function unreadNotificationCount(
  client: PoolClient,
  accountId: string,
  opts?: { kind?: InAppNotificationKind },
): Promise<number> {
  const row = opts?.kind
    ? await client.query(
        `SELECT count(*)::int AS c FROM in_app_notifications
         WHERE account_id = $1 AND read_at IS NULL AND kind = $2
           AND status = 'available' AND available_at <= now()`,
        [accountId, opts.kind],
      )
    : await client.query(
        `SELECT count(*)::int AS c FROM in_app_notifications
         WHERE account_id = $1 AND read_at IS NULL
           AND status = 'available' AND available_at <= now()`,
        [accountId],
      );
  return Number(row.rows[0]?.c ?? 0);
}
