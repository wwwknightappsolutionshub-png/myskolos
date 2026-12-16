-- Planned maintenance windows for the platform operations desk (Target A).

CREATE TABLE IF NOT EXISTS platform_maintenance_windows (
  id UUID PRIMARY KEY,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'scheduled',
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  created_by_platform_account_id UUID REFERENCES platform_accounts(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_maintenance_title_check CHECK (length(trim(title)) BETWEEN 3 AND 160),
  CONSTRAINT platform_maintenance_status_check CHECK (
    status IN ('scheduled', 'active', 'completed', 'cancelled')
  ),
  CONSTRAINT platform_maintenance_range_check CHECK (ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS platform_maintenance_starts_idx
  ON platform_maintenance_windows (starts_at DESC);
