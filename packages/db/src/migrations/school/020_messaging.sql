-- COM messaging Target A: school-local chat threads + in-app notifications.
-- Device push / SMS / email channel adapters remain deferred (COM-02 / OD-09).
-- Object-level ACL is enforced in application code; participants table is not sole authz.

CREATE TABLE IF NOT EXISTS chat_threads (
  id UUID PRIMARY KEY,
  subject TEXT NOT NULL,
  thread_kind TEXT NOT NULL,
  created_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chat_threads_subject_nonempty CHECK (length(trim(subject)) > 0),
  CONSTRAINT chat_threads_kind_check CHECK (
    thread_kind IN ('direct', 'support', 'class_notice')
  )
);

CREATE TABLE IF NOT EXISTS chat_thread_participants (
  thread_id UUID NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES school_accounts(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (thread_id, account_id)
);

CREATE INDEX IF NOT EXISTS chat_thread_participants_account_idx
  ON chat_thread_participants (account_id);

CREATE TABLE IF NOT EXISTS chat_messages (
  id UUID PRIMARY KEY,
  thread_id UUID NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  sender_account_id UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chat_messages_body_nonempty CHECK (length(trim(body)) > 0)
);

CREATE INDEX IF NOT EXISTS chat_messages_thread_idx
  ON chat_messages (thread_id, created_at ASC);

CREATE TABLE IF NOT EXISTS in_app_notifications (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES school_accounts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  href TEXT,
  source_type TEXT,
  source_id TEXT,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT in_app_notifications_kind_check CHECK (
    kind IN (
      'chat_message',
      'school_broadcast',
      'platform_broadcast',
      'system'
    )
  ),
  CONSTRAINT in_app_notifications_title_nonempty CHECK (length(trim(title)) > 0),
  CONSTRAINT in_app_notifications_body_nonempty CHECK (length(trim(body)) > 0)
);

CREATE INDEX IF NOT EXISTS in_app_notifications_account_idx
  ON in_app_notifications (account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS in_app_notifications_unread_idx
  ON in_app_notifications (account_id)
  WHERE read_at IS NULL;
