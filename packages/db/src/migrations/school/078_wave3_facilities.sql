-- Wave 3 facilities remainder: library holds/fines, store locations/requisitions/packs,
-- transport seat occupancy (no live GPS), hostel occupancy is query-only (existing boarders).
-- Write-off stays school_admin. Fine-to-fees posting is Wave 4.

CREATE TABLE IF NOT EXISTS library_rules (
  id SMALLINT PRIMARY KEY,
  daily_fine_kobo INT NOT NULL DEFAULT 0,
  max_open_loans INT NOT NULL DEFAULT 3,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  CONSTRAINT library_rules_singleton CHECK (id = 1),
  CONSTRAINT library_rules_fine_check CHECK (daily_fine_kobo >= 0 AND daily_fine_kobo <= 100000000),
  CONSTRAINT library_rules_loans_check CHECK (max_open_loans > 0 AND max_open_loans <= 40)
);

INSERT INTO library_rules (id, daily_fine_kobo, max_open_loans)
VALUES (1, 0, 3)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS library_holds (
  id UUID PRIMARY KEY,
  title_id UUID NOT NULL REFERENCES library_titles (id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES student_profiles (id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'queued',
  copy_id UUID REFERENCES library_copies (id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  decided_at TIMESTAMPTZ,
  CONSTRAINT library_holds_status_check CHECK (status IN ('queued', 'ready', 'cancelled', 'fulfilled'))
);

CREATE UNIQUE INDEX IF NOT EXISTS library_holds_open_uidx
  ON library_holds (title_id, student_id)
  WHERE status IN ('queued', 'ready');

CREATE INDEX IF NOT EXISTS library_holds_title_idx
  ON library_holds (title_id, created_at)
  WHERE status IN ('queued', 'ready');

CREATE TABLE IF NOT EXISTS library_fines (
  id UUID PRIMARY KEY,
  loan_id UUID NOT NULL REFERENCES library_loans (id) ON DELETE RESTRICT,
  previous_kobo INT NOT NULL,
  amount_kobo INT NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  CONSTRAINT library_fines_amount_check CHECK (amount_kobo >= 0 AND amount_kobo <= 100000000000),
  CONSTRAINT library_fines_previous_check CHECK (previous_kobo >= 0),
  CONSTRAINT library_fines_reason_nonempty CHECK (length(trim(reason)) > 0)
);

CREATE INDEX IF NOT EXISTS library_fines_loan_idx ON library_fines (loan_id, created_at);

CREATE TABLE IF NOT EXISTS store_locations (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  CONSTRAINT store_locations_name_nonempty CHECK (length(trim(name)) > 0),
  CONSTRAINT store_locations_code_nonempty CHECK (length(trim(code)) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS store_locations_code_uidx
  ON store_locations (lower(trim(code)));

INSERT INTO store_locations (id, name, code, active)
SELECT '00000000-0000-4000-8000-000000000010', 'Main store', 'MAIN', true
WHERE NOT EXISTS (SELECT 1 FROM store_locations WHERE lower(trim(code)) = 'main');

CREATE TABLE IF NOT EXISTS store_requisitions (
  id UUID PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'submitted',
  requested_for TEXT NOT NULL,
  staff_account_id UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  class_group_id UUID REFERENCES class_groups (id) ON DELETE SET NULL,
  department_label TEXT NOT NULL DEFAULT '',
  location_id UUID REFERENCES store_locations (id) ON DELETE SET NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  packed_at TIMESTAMPTZ,
  packed_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  CONSTRAINT store_requisitions_status_check CHECK (status IN ('submitted', 'packed', 'denied')),
  CONSTRAINT store_requisitions_for_check CHECK (requested_for IN ('staff', 'class', 'department'))
);

CREATE INDEX IF NOT EXISTS store_requisitions_status_idx ON store_requisitions (status, created_at DESC);

CREATE TABLE IF NOT EXISTS store_requisition_lines (
  id UUID PRIMARY KEY,
  requisition_id UUID NOT NULL REFERENCES store_requisitions (id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES store_items (id) ON DELETE RESTRICT,
  size_id UUID NOT NULL REFERENCES store_item_sizes (id) ON DELETE RESTRICT,
  qty INT NOT NULL,
  CONSTRAINT store_requisition_lines_qty_check CHECK (qty > 0 AND qty <= 10000000)
);

CREATE INDEX IF NOT EXISTS store_requisition_lines_req_idx ON store_requisition_lines (requisition_id);

CREATE TABLE IF NOT EXISTS store_packs (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  CONSTRAINT store_packs_name_nonempty CHECK (length(trim(name)) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS store_packs_name_uidx ON store_packs (lower(trim(name)));

CREATE TABLE IF NOT EXISTS store_pack_lines (
  id UUID PRIMARY KEY,
  pack_id UUID NOT NULL REFERENCES store_packs (id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES store_items (id) ON DELETE RESTRICT,
  size_id UUID NOT NULL REFERENCES store_item_sizes (id) ON DELETE RESTRICT,
  qty INT NOT NULL,
  CONSTRAINT store_pack_lines_qty_check CHECK (qty > 0 AND qty <= 10000000)
);

CREATE INDEX IF NOT EXISTS store_pack_lines_pack_idx ON store_pack_lines (pack_id);

ALTER TABLE store_movements
  ADD COLUMN IF NOT EXISTS location_id UUID REFERENCES store_locations (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS requisition_id UUID REFERENCES store_requisitions (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS pack_id UUID REFERENCES store_packs (id) ON DELETE SET NULL;
