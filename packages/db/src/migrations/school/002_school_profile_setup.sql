-- School profile + academic year foundation for SETUP-01 / SCH-01 (P0).
-- Checklist completion is DERIVED from domain rows, not client-supplied booleans.

CREATE TABLE IF NOT EXISTS school_profile (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  display_name TEXT NOT NULL,
  legal_name TEXT,
  school_code TEXT,
  phone TEXT,
  email TEXT,
  address_line1 TEXT,
  city TEXT,
  state_region TEXT,
  country_code CHAR(2) NOT NULL DEFAULT 'NG',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES school_accounts(id)
);

CREATE TABLE IF NOT EXISTS academic_years (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT academic_years_dates_check CHECK (ends_on >= starts_on),
  CONSTRAINT academic_years_status_check CHECK (status IN ('draft', 'active', 'closed'))
);

CREATE UNIQUE INDEX IF NOT EXISTS academic_years_name_uidx ON academic_years (lower(name));

-- Deferral metadata only; never stores "completed=true" forgeable flags.
CREATE TABLE IF NOT EXISTS setup_step_deferrals (
  step_code TEXT PRIMARY KEY,
  deferred_until TIMESTAMPTZ,
  deferred_by UUID REFERENCES school_accounts(id),
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT setup_step_deferrals_code_check CHECK (
    step_code IN ('school_profile', 'academic_year', 'campus', 'staff_directory')
  )
);
