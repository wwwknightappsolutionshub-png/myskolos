-- Clinic cupboard stock and PE/games excuses (Target A). Need-to-know health data only.

CREATE TABLE IF NOT EXISTS clinic_stock_items (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'unit',
  quantity INTEGER NOT NULL DEFAULT 0,
  expiry_on DATE,
  notes TEXT NOT NULL DEFAULT '',
  updated_by UUID REFERENCES school_accounts(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT clinic_stock_name_len CHECK (char_length(trim(name)) BETWEEN 1 AND 80),
  CONSTRAINT clinic_stock_unit_len CHECK (char_length(unit) BETWEEN 1 AND 24),
  CONSTRAINT clinic_stock_qty CHECK (quantity >= 0 AND quantity <= 1000000),
  CONSTRAINT clinic_stock_notes_len CHECK (char_length(notes) <= 400)
);

CREATE UNIQUE INDEX IF NOT EXISTS clinic_stock_name_uidx
  ON clinic_stock_items (lower(trim(name)));

CREATE TABLE IF NOT EXISTS clinic_stock_movements (
  id UUID PRIMARY KEY,
  item_id UUID NOT NULL REFERENCES clinic_stock_items(id) ON DELETE CASCADE,
  visit_id UUID REFERENCES student_sickbay_visits(id) ON DELETE SET NULL,
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT clinic_stock_move_delta CHECK (delta <> 0 AND abs(delta) <= 100000),
  CONSTRAINT clinic_stock_move_reason CHECK (char_length(reason) <= 200)
);

CREATE INDEX IF NOT EXISTS clinic_stock_move_item_idx
  ON clinic_stock_movements (item_id, created_at DESC);

CREATE TABLE IF NOT EXISTS student_activity_excuses (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT student_activity_excuses_kind CHECK (kind IN ('pe_excuse', 'return_to_class')),
  CONSTRAINT student_activity_excuses_status CHECK (status IN ('active', 'closed')),
  CONSTRAINT student_activity_excuses_dates CHECK (ends_on >= starts_on),
  CONSTRAINT student_activity_excuses_reason CHECK (char_length(trim(reason)) BETWEEN 1 AND 800)
);

CREATE INDEX IF NOT EXISTS student_activity_excuses_student_idx
  ON student_activity_excuses (student_id, starts_on DESC);
