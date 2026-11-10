ALTER TABLE school_control_settings
  ADD COLUMN IF NOT EXISTS data_protection_confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS data_protection_confirmed_by UUID REFERENCES school_accounts(id),
  ADD COLUMN IF NOT EXISTS report_position_print BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS report_position_families BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS behaviour_points_enabled BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS behaviour_point_categories (
  id UUID PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  points INT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT behaviour_point_categories_kind_check CHECK (kind IN ('commendation', 'concern')),
  CONSTRAINT behaviour_point_categories_points_check CHECK (points >= 1 AND points <= 10),
  CONSTRAINT behaviour_point_categories_name_check CHECK (length(trim(name)) > 0 AND length(name) <= 80)
);

CREATE UNIQUE INDEX IF NOT EXISTS behaviour_point_categories_kind_name_uidx
  ON behaviour_point_categories (kind, lower(trim(name)));

ALTER TABLE school_payment_setup
  ADD COLUMN IF NOT EXISTS paystack_subaccount_code TEXT,
  ADD COLUMN IF NOT EXISTS accept_paystack BOOLEAN NOT NULL DEFAULT false;
