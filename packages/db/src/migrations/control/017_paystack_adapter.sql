-- Wave 9: Paystack adapter (lab outbox or live secret_ref). SaaS checkouts stay on the
-- control plane — never mixed into a school fee ledger (OD-18).

CREATE TABLE IF NOT EXISTS platform_paystack_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  adapter TEXT NOT NULL DEFAULT 'none',
  secret_ref TEXT,
  webhook_secret_ref TEXT,
  public_key_ref TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by_platform_account_id UUID REFERENCES platform_accounts(id),
  CONSTRAINT platform_paystack_adapter_check CHECK (adapter IN ('none', 'outbox', 'live'))
);

INSERT INTO platform_paystack_settings (id, adapter)
VALUES (1, 'none')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS platform_paystack_checkouts (
  id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  reference TEXT NOT NULL,
  amount_kobo BIGINT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'NGN',
  status TEXT NOT NULL DEFAULT 'pending',
  email TEXT,
  school_invoice_id UUID,
  school_student_id UUID,
  school_pin_sale_id UUID,
  school_payroll_run_id UUID,
  saas_subscription_id UUID REFERENCES platform_subscription_records(id) ON DELETE RESTRICT,
  initiated_by_school_account_id UUID,
  initiated_by_platform_account_id UUID REFERENCES platform_accounts(id),
  authorization_url TEXT,
  access_code TEXT,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_paystack_checkouts_kind_check CHECK (
    kind IN ('school_fee', 'pin_sale', 'payroll_payout', 'saas_subscription')
  ),
  CONSTRAINT platform_paystack_checkouts_status_check CHECK (
    status IN ('pending', 'initialized', 'paid', 'failed')
  ),
  CONSTRAINT platform_paystack_checkouts_amount_pos CHECK (amount_kobo > 0),
  CONSTRAINT platform_paystack_checkouts_currency_check CHECK (currency = 'NGN'),
  CONSTRAINT platform_paystack_checkouts_saas_kind CHECK (
    (kind = 'saas_subscription' AND saas_subscription_id IS NOT NULL)
    OR (kind <> 'saas_subscription' AND saas_subscription_id IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS platform_paystack_checkouts_reference_uidx
  ON platform_paystack_checkouts (reference);
CREATE INDEX IF NOT EXISTS platform_paystack_checkouts_tenant_idx
  ON platform_paystack_checkouts (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS platform_paystack_events (
  id UUID PRIMARY KEY,
  event_id TEXT NOT NULL,
  reference TEXT NOT NULL,
  event_name TEXT NOT NULL,
  checkout_id UUID REFERENCES platform_paystack_checkouts(id) ON DELETE SET NULL,
  outcome TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_paystack_events_outcome_check CHECK (
    outcome IN ('applied', 'duplicate', 'ignored', 'rejected')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS platform_paystack_events_event_uidx
  ON platform_paystack_events (event_id);

ALTER TABLE platform_subscription_records
  DROP CONSTRAINT IF EXISTS platform_subscription_records_status_check;

ALTER TABLE platform_subscription_records
  ADD CONSTRAINT platform_subscription_records_status_check CHECK (
    status IN ('draft', 'issued', 'paid_manual', 'paid_paystack', 'void', 'overdue')
  );
