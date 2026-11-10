-- Platform queue of school payment-setup requests (assisted Paystack subaccount).
-- Operator acts here; live Paystack collection stays deferred.

CREATE TABLE IF NOT EXISTS tenant_payment_setup_requests (
  id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL UNIQUE REFERENCES tenants (id),
  school_name TEXT NOT NULL,
  tenant_slug TEXT NOT NULL,
  submitted_by_email TEXT NOT NULL,
  bank_name TEXT NOT NULL,
  account_name TEXT NOT NULL,
  account_number TEXT NOT NULL,
  show_to_parents BOOLEAN NOT NULL DEFAULT false,
  business_name TEXT NOT NULL,
  request_bank TEXT NOT NULL,
  request_account_number TEXT NOT NULL,
  request_account_name TEXT NOT NULL,
  finance_contact TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  contact_phone TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'submitted',
  operator_notes TEXT,
  acted_by UUID,
  acted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT tenant_payment_setup_requests_status_check CHECK (
    status IN ('submitted', 'acknowledged', 'in_progress', 'completed', 'declined')
  ),
  CONSTRAINT tenant_payment_setup_requests_acct_digits CHECK (account_number ~ '^\d{10}$'),
  CONSTRAINT tenant_payment_setup_requests_req_acct_digits CHECK (
    request_account_number ~ '^\d{10}$'
  )
);

CREATE INDEX IF NOT EXISTS tenant_payment_setup_requests_status_idx
  ON tenant_payment_setup_requests (status, updated_at DESC);
