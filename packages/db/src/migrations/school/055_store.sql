-- Facilities → Store (stock items, movements, stock counts, assets).

CREATE TABLE IF NOT EXISTS store_settings (
  id SMALLINT PRIMARY KEY CHECK (id = 1),
  parent_price_list BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO store_settings (id, parent_price_list) VALUES (1, false)
  ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS store_categories (
  id UUID PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  is_system BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES school_accounts(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT store_categories_kind_check CHECK (kind IN ('item', 'asset')),
  CONSTRAINT store_categories_name_check CHECK (length(trim(name)) > 0 AND length(name) <= 80)
);
CREATE UNIQUE INDEX IF NOT EXISTS store_categories_kind_name_uidx
  ON store_categories (kind, lower(name));

CREATE TABLE IF NOT EXISTS store_items (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  category_id UUID NOT NULL REFERENCES store_categories(id) ON DELETE RESTRICT,
  code TEXT,
  unit TEXT NOT NULL DEFAULT 'piece',
  reorder_qty INT NOT NULL DEFAULT 0,
  selling_price_kobo BIGINT,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  created_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT store_items_name_check CHECK (length(trim(name)) > 0 AND length(name) <= 160),
  CONSTRAINT store_items_code_check CHECK (code IS NULL OR (length(trim(code)) > 0 AND length(code) <= 40)),
  CONSTRAINT store_items_unit_check CHECK (length(trim(unit)) > 0 AND length(unit) <= 40),
  CONSTRAINT store_items_reorder_check CHECK (reorder_qty >= 0 AND reorder_qty <= 10000000),
  CONSTRAINT store_items_price_check CHECK (
    selling_price_kobo IS NULL OR (selling_price_kobo >= 0 AND selling_price_kobo <= 100000000000)
  ),
  CONSTRAINT store_items_notes_check CHECK (length(notes) <= 2000),
  CONSTRAINT store_items_status_check CHECK (status IN ('active', 'stopped'))
);
CREATE UNIQUE INDEX IF NOT EXISTS store_items_code_uidx ON store_items (lower(code)) WHERE code IS NOT NULL;
CREATE INDEX IF NOT EXISTS store_items_category_idx ON store_items (category_id, status);
CREATE INDEX IF NOT EXISTS store_items_name_idx ON store_items (lower(name));

CREATE TABLE IF NOT EXISTS store_item_sizes (
  id UUID PRIMARY KEY,
  item_id UUID NOT NULL REFERENCES store_items(id) ON DELETE CASCADE,
  size_label TEXT NOT NULL DEFAULT '',
  qty INT NOT NULL DEFAULT 0,
  selling_price_kobo BIGINT,
  avg_cost_kobo BIGINT NOT NULL DEFAULT 0,
  last_counted_on DATE,
  last_counted_by UUID REFERENCES school_accounts(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT store_item_sizes_label_check CHECK (length(size_label) <= 80),
  CONSTRAINT store_item_sizes_qty_check CHECK (qty >= 0 AND qty <= 10000000),
  CONSTRAINT store_item_sizes_price_check CHECK (
    selling_price_kobo IS NULL OR (selling_price_kobo >= 0 AND selling_price_kobo <= 100000000000)
  ),
  CONSTRAINT store_item_sizes_cost_check CHECK (avg_cost_kobo >= 0 AND avg_cost_kobo <= 100000000000)
);
CREATE UNIQUE INDEX IF NOT EXISTS store_item_sizes_uidx ON store_item_sizes (item_id, lower(size_label));
CREATE INDEX IF NOT EXISTS store_item_sizes_item_idx ON store_item_sizes (item_id);

CREATE TABLE IF NOT EXISTS store_movements (
  id UUID PRIMARY KEY,
  item_id UUID NOT NULL REFERENCES store_items(id) ON DELETE RESTRICT,
  size_id UUID NOT NULL REFERENCES store_item_sizes(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL,
  qty INT NOT NULL,
  unit_cost_kobo BIGINT,
  supplier TEXT NOT NULL DEFAULT '',
  delivery_note TEXT NOT NULL DEFAULT '',
  issued_to_type TEXT,
  student_id UUID REFERENCES student_profiles(id) ON DELETE SET NULL,
  staff_account_id UUID REFERENCES school_accounts(id) ON DELETE SET NULL,
  department_label TEXT NOT NULL DEFAULT '',
  class_group_id UUID REFERENCES class_groups(id) ON DELETE SET NULL,
  note TEXT NOT NULL DEFAULT '',
  receipt_no TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  ledger_charge_id UUID,
  created_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT store_movements_kind_check CHECK (
    kind IN ('receive', 'issue', 'sale', 'return', 'write_off', 'count_adjust')
  ),
  CONSTRAINT store_movements_qty_check CHECK (qty <> 0 AND abs(qty) <= 10000000),
  CONSTRAINT store_movements_issued_check CHECK (
    issued_to_type IS NULL OR issued_to_type IN ('student', 'staff', 'department')
  )
);
CREATE INDEX IF NOT EXISTS store_movements_item_idx ON store_movements (item_id, created_at DESC);
CREATE INDEX IF NOT EXISTS store_movements_kind_idx ON store_movements (kind, created_at DESC);

CREATE TABLE IF NOT EXISTS store_stock_counts (
  id UUID PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'draft',
  created_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  submitted_by UUID REFERENCES school_accounts(id) ON DELETE SET NULL,
  approved_by UUID REFERENCES school_accounts(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  submitted_at TIMESTAMPTZ,
  approved_at TIMESTAMPTZ,
  CONSTRAINT store_stock_counts_status_check CHECK (status IN ('draft', 'submitted', 'approved'))
);
CREATE INDEX IF NOT EXISTS store_stock_counts_status_idx ON store_stock_counts (status, created_at DESC);

CREATE TABLE IF NOT EXISTS store_stock_count_lines (
  id UUID PRIMARY KEY,
  count_id UUID NOT NULL REFERENCES store_stock_counts(id) ON DELETE CASCADE,
  size_id UUID NOT NULL REFERENCES store_item_sizes(id) ON DELETE RESTRICT,
  system_qty INT NOT NULL,
  physical_qty INT,
  comment TEXT NOT NULL DEFAULT '',
  CONSTRAINT store_stock_count_lines_uid UNIQUE (count_id, size_id),
  CONSTRAINT store_stock_count_lines_sys_check CHECK (system_qty >= 0 AND system_qty <= 10000000),
  CONSTRAINT store_stock_count_lines_phys_check CHECK (
    physical_qty IS NULL OR (physical_qty >= 0 AND physical_qty <= 10000000)
  ),
  CONSTRAINT store_stock_count_lines_comment_check CHECK (length(comment) <= 500)
);

CREATE TABLE IF NOT EXISTS store_assets (
  id UUID PRIMARY KEY,
  tag_number TEXT NOT NULL,
  category_id UUID NOT NULL REFERENCES store_categories(id) ON DELETE RESTRICT,
  description TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '',
  custodian_type TEXT NOT NULL DEFAULT 'none',
  staff_account_id UUID REFERENCES school_accounts(id) ON DELETE SET NULL,
  department_label TEXT NOT NULL DEFAULT '',
  condition TEXT NOT NULL,
  status TEXT NOT NULL,
  bought_on DATE,
  cost_kobo BIGINT,
  serial_number TEXT NOT NULL DEFAULT '',
  supplier TEXT NOT NULL DEFAULT '',
  created_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT store_assets_tag_check CHECK (length(trim(tag_number)) > 0 AND length(tag_number) <= 80),
  CONSTRAINT store_assets_desc_check CHECK (length(trim(description)) > 0 AND length(description) <= 200),
  CONSTRAINT store_assets_location_check CHECK (length(location) <= 160),
  CONSTRAINT store_assets_custodian_check CHECK (custodian_type IN ('none', 'staff', 'department')),
  CONSTRAINT store_assets_condition_check CHECK (condition IN ('new', 'good', 'fair', 'poor', 'broken')),
  CONSTRAINT store_assets_status_check CHECK (status IN ('in_use', 'in_store', 'under_repair')),
  CONSTRAINT store_assets_cost_check CHECK (
    cost_kobo IS NULL OR (cost_kobo >= 0 AND cost_kobo <= 100000000000)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS store_assets_tag_uidx ON store_assets (lower(tag_number));
CREATE INDEX IF NOT EXISTS store_assets_category_idx ON store_assets (category_id, status);
