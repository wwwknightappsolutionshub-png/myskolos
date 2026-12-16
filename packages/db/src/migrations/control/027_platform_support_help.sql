-- Platform Support & Help (control plane). Ticket metadata only — no pupil rows (ADR-017 B4).

CREATE TABLE IF NOT EXISTS platform_support_tickets (
  id UUID PRIMARY KEY,
  ticket_ref TEXT NOT NULL UNIQUE,
  tenant_id UUID REFERENCES tenants(id) ON DELETE SET NULL,
  subject TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  priority TEXT NOT NULL DEFAULT 'normal',
  category TEXT NOT NULL DEFAULT 'general',
  created_by_kind TEXT NOT NULL,
  created_by_platform_account_id UUID REFERENCES platform_accounts(id) ON DELETE SET NULL,
  created_by_school_account_id UUID,
  assigned_platform_account_id UUID REFERENCES platform_accounts(id) ON DELETE SET NULL,
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_support_tickets_subject_check CHECK (length(trim(subject)) BETWEEN 3 AND 200),
  CONSTRAINT platform_support_tickets_status_check CHECK (
    status IN ('open', 'in_progress', 'waiting_school', 'resolved', 'closed')
  ),
  CONSTRAINT platform_support_tickets_priority_check CHECK (
    priority IN ('low', 'normal', 'high', 'urgent')
  ),
  CONSTRAINT platform_support_tickets_created_by_check CHECK (
    created_by_kind IN ('platform', 'school')
  )
);

CREATE INDEX IF NOT EXISTS platform_support_tickets_tenant_idx
  ON platform_support_tickets (tenant_id, status, last_activity_at DESC);

CREATE TABLE IF NOT EXISTS platform_support_ticket_messages (
  id UUID PRIMARY KEY,
  ticket_id UUID NOT NULL REFERENCES platform_support_tickets(id) ON DELETE CASCADE,
  author_kind TEXT NOT NULL,
  author_platform_account_id UUID REFERENCES platform_accounts(id) ON DELETE SET NULL,
  author_school_account_id UUID,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_support_ticket_messages_author_check CHECK (
    author_kind IN ('platform', 'school')
  ),
  CONSTRAINT platform_support_ticket_messages_body_check CHECK (
    length(trim(body)) BETWEEN 1 AND 8000
  )
);

CREATE INDEX IF NOT EXISTS platform_support_ticket_messages_ticket_idx
  ON platform_support_ticket_messages (ticket_id, created_at ASC);

CREATE TABLE IF NOT EXISTS platform_support_kb_articles (
  id UUID PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  audience TEXT NOT NULL DEFAULT 'school_admin',
  status TEXT NOT NULL DEFAULT 'draft',
  sort_order INT NOT NULL DEFAULT 0,
  updated_by_platform_account_id UUID REFERENCES platform_accounts(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_support_kb_slug_check CHECK (slug ~ '^[a-z][a-z0-9-]{2,80}$'),
  CONSTRAINT platform_support_kb_audience_check CHECK (
    audience IN ('operator', 'school_admin', 'guardian')
  ),
  CONSTRAINT platform_support_kb_status_check CHECK (status IN ('draft', 'published', 'archived'))
);

CREATE TABLE IF NOT EXISTS platform_support_faqs (
  id UUID PRIMARY KEY,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  audience TEXT NOT NULL DEFAULT 'school_admin',
  status TEXT NOT NULL DEFAULT 'draft',
  sort_order INT NOT NULL DEFAULT 0,
  updated_by_platform_account_id UUID REFERENCES platform_accounts(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_support_faqs_audience_check CHECK (
    audience IN ('operator', 'school_admin', 'guardian')
  ),
  CONSTRAINT platform_support_faqs_status_check CHECK (status IN ('draft', 'published', 'archived')),
  CONSTRAINT platform_support_faqs_question_check CHECK (length(trim(question)) BETWEEN 3 AND 300),
  CONSTRAINT platform_support_faqs_answer_check CHECK (length(trim(answer)) BETWEEN 1 AND 4000)
);