-- Flutterwave standard checkout sessions (control plane). Settlement applies in tenant DB on webhook.

CREATE TABLE IF NOT EXISTS platform_flutterwave_checkouts (
  id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  reference TEXT NOT NULL,
  flw_tx_id BIGINT,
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
  CONSTRAINT platform_flutterwave_checkouts_kind_check CHECK (
    kind IN ('school_fee', 'pin_sale', 'saas_subscription')
  ),
  CONSTRAINT platform_flutterwave_checkouts_status_check CHECK (
    status IN ('pending', 'initialized', 'paid', 'failed')
  ),
  CONSTRAINT platform_flutterwave_checkouts_amount_pos CHECK (amount_kobo > 0),
  CONSTRAINT platform_flutterwave_checkouts_currency_check CHECK (currency = 'NGN')
);

CREATE UNIQUE INDEX IF NOT EXISTS platform_flutterwave_checkouts_reference_uidx
  ON platform_flutterwave_checkouts (reference);
CREATE INDEX IF NOT EXISTS platform_flutterwave_checkouts_tenant_idx
  ON platform_flutterwave_checkouts (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS platform_flutterwave_events (
  id UUID PRIMARY KEY,
  event_id TEXT NOT NULL,
  reference TEXT,
  event_type TEXT NOT NULL,
  checkout_id UUID REFERENCES platform_flutterwave_checkouts(id) ON DELETE SET NULL,
  outcome TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_flutterwave_events_outcome_check CHECK (
    outcome IN ('applied', 'duplicate', 'ignored', 'rejected')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS platform_flutterwave_events_event_uidx
  ON platform_flutterwave_events (event_id);