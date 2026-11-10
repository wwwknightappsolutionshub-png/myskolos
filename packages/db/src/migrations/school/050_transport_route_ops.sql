-- Per-route fee, optional vehicle, driver clock in/out for last-seen / on-road status.

ALTER TABLE transport_routes
  ALTER COLUMN vehicle_id DROP NOT NULL;

ALTER TABLE transport_routes
  ADD COLUMN IF NOT EXISTS amount_kobo BIGINT NOT NULL DEFAULT 0;

ALTER TABLE transport_routes DROP CONSTRAINT IF EXISTS transport_routes_amount_check;
ALTER TABLE transport_routes ADD CONSTRAINT transport_routes_amount_check
  CHECK (amount_kobo >= 0 AND amount_kobo <= 100000000000);

UPDATE transport_routes r
SET amount_kobo = s.amount_kobo
FROM transport_fee_settings s
WHERE r.amount_kobo = 0 AND s.id = 1 AND s.amount_kobo > 0;

CREATE TABLE IF NOT EXISTS transport_driver_clocks (
  id UUID PRIMARY KEY,
  driver_id UUID NOT NULL REFERENCES transport_drivers(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  source TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT transport_driver_clocks_kind_check CHECK (kind IN ('clock_in', 'clock_out')),
  CONSTRAINT transport_driver_clocks_source_check CHECK (source IN ('dashboard', 'scan'))
);
CREATE INDEX IF NOT EXISTS transport_driver_clocks_driver_idx
  ON transport_driver_clocks (driver_id, created_at DESC);
