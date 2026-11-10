-- Platform Target A messaging: broadcasts to tenants + operator↔school-admin chat.
-- Stored on control plane only (tenant_id references). No pupil/guardian rows here.
-- Device push vendors remain deferred — delivery into school in_app_notifications is in-app.

CREATE TABLE IF NOT EXISTS platform_broadcasts (
  id UUID PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  audience TEXT NOT NULL DEFAULT 'school_admins',
  created_by UUID NOT NULL REFERENCES platform_accounts(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_broadcasts_title_nonempty CHECK (length(trim(title)) > 0),
  CONSTRAINT platform_broadcasts_body_nonempty CHECK (length(trim(body)) > 0),
  CONSTRAINT platform_broadcasts_audience_check CHECK (
    audience IN ('school_admins', 'all_staff', 'all_accounts')
  )
);

CREATE TABLE IF NOT EXISTS platform_broadcast_deliveries (
  broadcast_id UUID NOT NULL REFERENCES platform_broadcasts(id) ON DELETE CASCADE,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  recipient_count INT NOT NULL DEFAULT 0,
  error_code TEXT,
  delivered_at TIMESTAMPTZ,
  PRIMARY KEY (broadcast_id, tenant_id),
  CONSTRAINT platform_broadcast_deliveries_status_check CHECK (
    status IN ('pending', 'delivered', 'failed', 'skipped')
  )
);

CREATE TABLE IF NOT EXISTS platform_chat_threads (
  id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  subject TEXT NOT NULL,
  created_by_platform_account_id UUID NOT NULL REFERENCES platform_accounts(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_chat_threads_subject_nonempty CHECK (length(trim(subject)) > 0)
);

CREATE INDEX IF NOT EXISTS platform_chat_threads_tenant_idx
  ON platform_chat_threads (tenant_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS platform_chat_messages (
  id UUID PRIMARY KEY,
  thread_id UUID NOT NULL REFERENCES platform_chat_threads(id) ON DELETE CASCADE,
  sender_realm TEXT NOT NULL,
  sender_account_id UUID NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_chat_messages_body_nonempty CHECK (length(trim(body)) > 0),
  CONSTRAINT platform_chat_messages_realm_check CHECK (
    sender_realm IN ('platform', 'school')
  )
);

CREATE INDEX IF NOT EXISTS platform_chat_messages_thread_idx
  ON platform_chat_messages (thread_id, created_at ASC);
