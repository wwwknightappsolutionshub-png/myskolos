CREATE TABLE IF NOT EXISTS platform_stripe_checkouts (
  id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  reference TEXT NOT NULL,
  stripe_session_id TEXT,
  amount_kobo BIGINT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'NGN',
  status TEXT NOT NULL DEFAULT 'pending',
  email TEXT,
  school_invoice_id UUID,
  school_student_id UUID,
  school_pin_sale_id UUID,
  saas_subscription_id UUID REFERENCES platform_subscription_records(id) ON DELETE RESTRICT,
  initiated_by_school_account_id UUID,
  initiated_by_platform_account_id UUID REFERENCES platform_accounts(id),
  checkout_url TEXT,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_stripe_checkouts_kind_check CHECK (
    kind IN ('school_fee', 'pin_sale', 'saas_subscription')
  ),
  CONSTRAINT platform_stripe_checkouts_status_check CHECK (
    status IN ('pending', 'initialized', 'paid', 'failed')
  ),
  CONSTRAINT platform_stripe_checkouts_amount_pos CHECK (amount_kobo > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS platform_stripe_checkouts_reference_uidx
  ON platform_stripe_checkouts (reference);
CREATE INDEX IF NOT EXISTS platform_stripe_checkouts_stripe_session_idx
  ON platform_stripe_checkouts (stripe_session_id);

CREATE TABLE IF NOT EXISTS platform_stripe_events (
  id UUID PRIMARY KEY,
  event_id TEXT NOT NULL,
  reference TEXT,
  event_type TEXT NOT NULL,
  checkout_id UUID REFERENCES platform_stripe_checkouts(id) ON DELETE SET NULL,
  outcome TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_stripe_events_outcome_check CHECK (
    outcome IN ('applied', 'duplicate', 'ignored', 'rejected')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS platform_stripe_events_event_uidx
  ON platform_stripe_events (event_id);