import type { Pool, PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';
import { newId } from './migrate.js';
import { assertPlatformFeatureFlag } from './platform-feature-flags.js';
import type { TenantConnectionManager } from './connection-manager.js';
import type { TenantRecord } from './registry.js';
import { createInAppNotification } from './messaging.js';

export type PlatformBroadcastAudience = 'school_admins' | 'all_staff' | 'all_accounts';

export type PlatformBroadcast = {
  id: string;
  title: string;
  body: string;
  audience: PlatformBroadcastAudience;
  createdBy: string;
  createdAt: string;
};

export type PlatformChatThread = {
  id: string;
  tenantId: string;
  subject: string;
  createdByPlatformAccountId: string;
  createdAt: string;
  updatedAt: string;
};

export type PlatformChatMessage = {
  id: string;
  threadId: string;
  senderRealm: 'platform' | 'school';
  senderAccountId: string;
  body: string;
  createdAt: string;
};

function mapBroadcast(r: Record<string, unknown>): PlatformBroadcast {
  return {
    id: String(r.id),
    title: String(r.title),
    body: String(r.body),
    audience: String(r.audience) as PlatformBroadcastAudience,
    createdBy: String(r.created_by),
    createdAt: new Date(String(r.created_at)).toISOString(),
  };
}

function mapThread(r: Record<string, unknown>): PlatformChatThread {
  return {
    id: String(r.id),
    tenantId: String(r.tenant_id),
    subject: String(r.subject),
    createdByPlatformAccountId: String(r.created_by_platform_account_id),
    createdAt: new Date(String(r.created_at)).toISOString(),
    updatedAt: new Date(String(r.updated_at)).toISOString(),
  };
}

function mapMessage(r: Record<string, unknown>): PlatformChatMessage {
  return {
    id: String(r.id),
    threadId: String(r.thread_id),
    senderRealm: String(r.sender_realm) as 'platform' | 'school',
    senderAccountId: String(r.sender_account_id),
    body: String(r.body),
    createdAt: new Date(String(r.created_at)).toISOString(),
  };
}

async function recipientIdsForAudience(
  client: PoolClient,
  audience: PlatformBroadcastAudience,
): Promise<string[]> {
  if (audience === 'school_admins') {
    const rows = await client.query(
      `SELECT DISTINCT a.id
       FROM school_accounts a
       JOIN account_roles r ON r.account_id = a.id
       WHERE a.status = 'active' AND r.role_id = 'school_admin'`,
    );
    return rows.rows.map((r) => String(r.id));
  }
  if (audience === 'all_staff') {
    const rows = await client.query(
      `SELECT DISTINCT a.id
       FROM school_accounts a
       JOIN account_roles r ON r.account_id = a.id
       WHERE a.status = 'active' AND r.role_id IN ('school_admin', 'teacher')`,
    );
    return rows.rows.map((r) => String(r.id));
  }
  const rows = await client.query(`SELECT id FROM school_accounts WHERE status = 'active'`);
  return rows.rows.map((r) => String(r.id));
}

/**
 * Platform → tenants in-app broadcast (Target A).
 * Fans out into each ACTIVE school's in_app_notifications. No device-push vendor.
 */
export async function createPlatformBroadcast(
  controlPool: Pool,
  connections: TenantConnectionManager,
  input: {
    platformAccountId: string;
    title: string;
    body: string;
    audience: PlatformBroadcastAudience;
    /** When set, only these ACTIVE tenants; otherwise all ACTIVE. */
    tenantIds?: string[] | undefined;
  },
): Promise<{
  broadcast: PlatformBroadcast;
  deliveries: Array<{ tenantId: string; status: string; recipientCount: number }>;
}> {
  await assertPlatformFeatureFlag(controlPool, { code: 'platform_tenant_broadcasts' });

  const title = input.title.trim();
  const body = input.body.trim();
  if (!title || !body) {
    throw new TenantAccessError('BROADCAST_INVALID', 'title and body required');
  }

  const id = newId();
  await controlPool.query(
    `INSERT INTO platform_broadcasts (id, title, body, audience, created_by)
     VALUES ($1,$2,$3,$4,$5)`,
    [id, title, body, input.audience, input.platformAccountId],
  );

  const tenants = input.tenantIds?.length
    ? await controlPool.query(
        `SELECT id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref, schema_version
         FROM tenants
         WHERE lifecycle_state = 'ACTIVE' AND id = ANY($1::uuid[])`,
        [input.tenantIds],
      )
    : await controlPool.query(
        `SELECT id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref, schema_version
         FROM tenants
         WHERE lifecycle_state = 'ACTIVE'`,
      );

  const deliveries: Array<{ tenantId: string; status: string; recipientCount: number }> = [];

  for (const row of tenants.rows) {
    const tenantId = String(row.id);
    const record: TenantRecord = {
      id: tenantId,
      slug: String(row.slug),
      displayName: String(row.display_name),
      lifecycleState: String(row.lifecycle_state) as TenantRecord['lifecycleState'],
      primaryHost: String(row.primary_host),
      dbName: String(row.db_name),
      dbRole: String(row.db_role),
      secretRef: String(row.secret_ref),
      schemaVersion: row.schema_version == null ? null : String(row.schema_version),
    };

    try {
      const recipientCount = await connections.withTenantClient(record, async (client) => {
        const recipients = await recipientIdsForAudience(client, input.audience);
        for (const accountId of recipients) {
          await createInAppNotification(client, {
            accountId,
            kind: 'platform_broadcast',
            title,
            body,
            href: '/app/notifications',
            sourceType: 'platform_broadcast',
            sourceId: id,
          });
        }
        return recipients.length;
      });

      await controlPool.query(
        `INSERT INTO platform_broadcast_deliveries
           (broadcast_id, tenant_id, status, recipient_count, delivered_at)
         VALUES ($1,$2,'delivered',$3,now())`,
        [id, tenantId, recipientCount],
      );
      deliveries.push({ tenantId, status: 'delivered', recipientCount });
    } catch (err) {
      const code = err instanceof Error ? err.message.slice(0, 120) : 'DELIVERY_FAILED';
      await controlPool.query(
        `INSERT INTO platform_broadcast_deliveries
           (broadcast_id, tenant_id, status, recipient_count, error_code, delivered_at)
         VALUES ($1,$2,'failed',0,$3,now())`,
        [id, tenantId, code],
      );
      deliveries.push({ tenantId, status: 'failed', recipientCount: 0 });
    }
  }

  const broadcastRow = await controlPool.query(`SELECT * FROM platform_broadcasts WHERE id = $1`, [
    id,
  ]);
  return {
    broadcast: mapBroadcast(broadcastRow.rows[0] as Record<string, unknown>),
    deliveries,
  };
}

export async function listPlatformBroadcasts(
  controlPool: Pool,
  limit = 50,
): Promise<PlatformBroadcast[]> {
  const rows = await controlPool.query(
    `SELECT * FROM platform_broadcasts ORDER BY created_at DESC LIMIT $1`,
    [Math.min(Math.max(limit, 1), 100)],
  );
  return rows.rows.map((r) => mapBroadcast(r as Record<string, unknown>));
}

export async function createPlatformChatThread(
  controlPool: Pool,
  connections: TenantConnectionManager,
  input: {
    platformAccountId: string;
    tenantId: string;
    subject: string;
    firstMessage: string;
  },
): Promise<{ thread: PlatformChatThread; message: PlatformChatMessage }> {
  const subject = input.subject.trim();
  const firstMessage = input.firstMessage.trim();
  if (!subject || !firstMessage) {
    throw new TenantAccessError('CHAT_INVALID', 'subject and message required');
  }

  const tenantRow = await controlPool.query(
    `SELECT id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref, schema_version
     FROM tenants WHERE id = $1`,
    [input.tenantId],
  );
  if (!tenantRow.rows[0]) throw new TenantAccessError('TENANT_NOT_FOUND', 'tenant not found');
  const row = tenantRow.rows[0];
  const record: TenantRecord = {
    id: String(row.id),
    slug: String(row.slug),
    displayName: String(row.display_name),
    lifecycleState: String(row.lifecycle_state) as TenantRecord['lifecycleState'],
    primaryHost: String(row.primary_host),
    dbName: String(row.db_name),
    dbRole: String(row.db_role),
    secretRef: String(row.secret_ref),
    schemaVersion: row.schema_version == null ? null : String(row.schema_version),
  };

  const threadId = newId();
  await controlPool.query(
    `INSERT INTO platform_chat_threads
       (id, tenant_id, subject, created_by_platform_account_id, platform_read_at)
     VALUES ($1,$2,$3,$4,now())`,
    [threadId, input.tenantId, subject, input.platformAccountId],
  );
  const messageId = newId();
  await controlPool.query(
    `INSERT INTO platform_chat_messages
       (id, thread_id, sender_realm, sender_account_id, body)
     VALUES ($1,$2,'platform',$3,$4)`,
    [messageId, threadId, input.platformAccountId, firstMessage],
  );

  // Notify school admins in that tenant (in-app only)
  await connections.withTenantClient(record, async (client) => {
    const admins = await recipientIdsForAudience(client, 'school_admins');
    for (const accountId of admins) {
      await createInAppNotification(client, {
        accountId,
        kind: 'chat_message',
        title: subject,
        body: firstMessage.slice(0, 280),
        href: `/app/messages?platformThread=${threadId}`,
        sourceType: 'platform_chat_thread',
        sourceId: threadId,
      });
    }
  });

  const t = await controlPool.query(`SELECT * FROM platform_chat_threads WHERE id = $1`, [
    threadId,
  ]);
  const m = await controlPool.query(`SELECT * FROM platform_chat_messages WHERE id = $1`, [
    messageId,
  ]);
  return {
    thread: mapThread(t.rows[0] as Record<string, unknown>),
    message: mapMessage(m.rows[0] as Record<string, unknown>),
  };
}

export async function listPlatformChatThreads(
  controlPool: Pool,
  opts?: { tenantId?: string | undefined; limit?: number | undefined },
): Promise<PlatformChatThread[]> {
  const limit = Math.min(Math.max(opts?.limit ?? 50, 1), 100);
  const rows = opts?.tenantId
    ? await controlPool.query(
        `SELECT * FROM platform_chat_threads WHERE tenant_id = $1
         ORDER BY updated_at DESC LIMIT $2`,
        [opts.tenantId, limit],
      )
    : await controlPool.query(
        `SELECT * FROM platform_chat_threads ORDER BY updated_at DESC LIMIT $1`,
        [limit],
      );
  return rows.rows.map((r) => mapThread(r as Record<string, unknown>));
}

export async function listPlatformChatMessages(
  controlPool: Pool,
  threadId: string,
  opts?: { tenantId?: string; markPlatformRead?: boolean },
): Promise<PlatformChatMessage[]> {
  const thread = await controlPool.query(
    `SELECT * FROM platform_chat_threads WHERE id = $1 AND ($2::uuid IS NULL OR tenant_id = $2)`,
    [threadId, opts?.tenantId ?? null],
  );
  if (!thread.rows[0]) throw new TenantAccessError('CHAT_NOT_FOUND', 'thread not found');
  if (opts?.markPlatformRead) {
    await controlPool.query(
      `UPDATE platform_chat_threads SET platform_read_at = now() WHERE id = $1`,
      [threadId],
    );
  }
  const rows = await controlPool.query(
    `SELECT * FROM platform_chat_messages WHERE thread_id = $1 ORDER BY created_at ASC LIMIT 500`,
    [threadId],
  );
  return rows.rows.map((r) => mapMessage(r as Record<string, unknown>));
}

export type PlatformMessagingNotice = {
  id: string;
  threadId: string;
  tenantId: string;
  title: string;
  detail: string;
  href: string;
  createdAt: string;
};

/** Unread school→platform replies for the operator bell + Messaging badge. */
export async function getPlatformMessagingInboxSummary(
  controlPool: Pool,
): Promise<{ unread: number; notices: PlatformMessagingNotice[] }> {
  const rows = await controlPool.query(
    `SELECT t.id AS thread_id, t.tenant_id, t.subject, t.updated_at,
            m.body AS preview, m.created_at AS message_at
     FROM platform_chat_threads t
     JOIN LATERAL (
       SELECT body, created_at, sender_realm
       FROM platform_chat_messages
       WHERE thread_id = t.id
       ORDER BY created_at DESC
       LIMIT 1
     ) m ON true
     WHERE m.sender_realm = 'school'
       AND (t.platform_read_at IS NULL OR m.created_at > t.platform_read_at)
     ORDER BY m.created_at DESC
     LIMIT 20`,
  );
  const notices: PlatformMessagingNotice[] = rows.rows.map((r) => ({
    id: `msg-${String(r.thread_id)}`,
    threadId: String(r.thread_id),
    tenantId: String(r.tenant_id),
    title: 'New school reply',
    detail: `${String(r.subject)} · ${String(r.preview).slice(0, 80)}`,
    href: `/platform/messaging?thread=${String(r.thread_id)}`,
    createdAt: new Date(String(r.message_at)).toISOString(),
  }));
  return { unread: notices.length, notices };
}

export async function postPlatformChatMessage(
  controlPool: Pool,
  connections: TenantConnectionManager,
  input: {
    threadId: string;
    senderRealm: 'platform' | 'school';
    senderAccountId: string;
    body: string;
    /** Required when senderRealm=school — bind to that tenant only. */
    tenantId?: string;
  },
): Promise<PlatformChatMessage> {
  const body = input.body.trim();
  if (!body) throw new TenantAccessError('CHAT_INVALID', 'message body required');

  const threadRow = await controlPool.query(
    `SELECT * FROM platform_chat_threads WHERE id = $1`,
    [input.threadId],
  );
  if (!threadRow.rows[0]) throw new TenantAccessError('CHAT_NOT_FOUND', 'thread not found');
  const thread = mapThread(threadRow.rows[0] as Record<string, unknown>);

  if (input.senderRealm === 'school') {
    if (!input.tenantId || input.tenantId !== thread.tenantId) {
      throw new TenantAccessError('CHAT_FORBIDDEN', 'tenant mismatch');
    }
  }

  const id = newId();
  await controlPool.query(
    `INSERT INTO platform_chat_messages
       (id, thread_id, sender_realm, sender_account_id, body)
     VALUES ($1,$2,$3,$4,$5)`,
    [id, input.threadId, input.senderRealm, input.senderAccountId, body],
  );
  await controlPool.query(`UPDATE platform_chat_threads SET updated_at = now() WHERE id = $1`, [
    input.threadId,
  ]);

  if (input.senderRealm === 'platform') {
    const tenantMeta = await controlPool.query(
      `SELECT id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref, schema_version
       FROM tenants WHERE id = $1`,
      [thread.tenantId],
    );
    if (tenantMeta.rows[0]) {
      const row = tenantMeta.rows[0];
      const record: TenantRecord = {
        id: String(row.id),
        slug: String(row.slug),
        displayName: String(row.display_name),
        lifecycleState: String(row.lifecycle_state) as TenantRecord['lifecycleState'],
        primaryHost: String(row.primary_host),
        dbName: String(row.db_name),
        dbRole: String(row.db_role),
        secretRef: String(row.secret_ref),
        schemaVersion: row.schema_version == null ? null : String(row.schema_version),
      };
      await connections.withTenantClient(record, async (client) => {
        const admins = await recipientIdsForAudience(client, 'school_admins');
        for (const accountId of admins) {
          await createInAppNotification(client, {
            accountId,
            kind: 'chat_message',
            title: thread.subject,
            body: body.slice(0, 280),
            href: `/app/messages?platformThread=${thread.id}`,
            sourceType: 'platform_chat_thread',
            sourceId: thread.id,
          });
        }
      });
    }
  }

  const m = await controlPool.query(`SELECT * FROM platform_chat_messages WHERE id = $1`, [id]);
  return mapMessage(m.rows[0] as Record<string, unknown>);
}
