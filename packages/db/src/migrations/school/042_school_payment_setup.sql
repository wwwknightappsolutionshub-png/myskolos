-- School-local payment setup (bank transfer details + Paystack assisted-setup request).
-- Live card collection remains deferred; this table records submitted setup, not a gateway.

CREATE TABLE IF NOT EXISTS school_payment_setup (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  bank_name TEXT,
  account_name TEXT,
  account_number TEXT,
  show_to_parents BOOLEAN NOT NULL DEFAULT false,
  business_name TEXT,
  request_bank TEXT,
  request_account_number TEXT,
  request_account_name TEXT,
  finance_contact TEXT,
  contact_email TEXT,
  contact_phone TEXT,
  request_status TEXT NOT NULL DEFAULT 'not_submitted',
  submitted_at TIMESTAMPTZ,
  submitted_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT school_payment_setup_request_status_check CHECK (
    request_status IN ('not_submitted', 'submitted')
  ),
  CONSTRAINT school_payment_setup_acct_digits CHECK (
    account_number IS NULL OR account_number ~ '^\d{10}$'
  ),
  CONSTRAINT school_payment_setup_req_acct_digits CHECK (
    request_account_number IS NULL OR request_account_number ~ '^\d{10}$'
  )
);

INSERT INTO school_payment_setup (id) VALUES (1)
  ON CONFLICT (id) DO NOTHING;
