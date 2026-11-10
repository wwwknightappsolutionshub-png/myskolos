-- L6 AST-01: disposal is not delete; allocation history; reuse store_assets (no second register).
-- No depreciation, journals, barcodes, or campus FK (location stays school-entered text).

ALTER TABLE store_assets DROP CONSTRAINT IF EXISTS store_assets_status_check;
ALTER TABLE store_assets ADD CONSTRAINT store_assets_status_check
  CHECK (status IN ('in_use', 'in_store', 'under_repair', 'disposed'));

CREATE TABLE IF NOT EXISTS asset_events (
  id UUID PRIMARY KEY,
  store_asset_id UUID NOT NULL REFERENCES store_assets (id) ON DELETE RESTRICT,
  actor_account_id UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  action TEXT NOT NULL,
  detail TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT asset_events_action_check CHECK (
    action IN ('register', 'allocate', 'reassign', 'update', 'dispose')
  )
);

CREATE INDEX IF NOT EXISTS asset_events_asset_idx
  ON asset_events (store_asset_id, created_at);

CREATE TABLE IF NOT EXISTS asset_disposals (
  id UUID PRIMARY KEY,
  store_asset_id UUID NOT NULL REFERENCES store_assets (id) ON DELETE RESTRICT,
  disposed_on DATE NOT NULL,
  reason TEXT NOT NULL,
  note TEXT,
  disposed_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT asset_disposals_asset_uid UNIQUE (store_asset_id),
  CONSTRAINT asset_disposals_reason_check CHECK (char_length(reason) BETWEEN 2 AND 400),
  CONSTRAINT asset_disposals_note_check CHECK (note IS NULL OR char_length(note) <= 800)
);
