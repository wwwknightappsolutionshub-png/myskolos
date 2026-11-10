ALTER TABLE transport_incidents
  ADD COLUMN IF NOT EXISTS other_comments TEXT NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'transport_incidents_comments_check'
  ) THEN
    ALTER TABLE transport_incidents
      ADD CONSTRAINT transport_incidents_comments_check
      CHECK (length(other_comments) <= 2000);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes WHERE indexname = 'transport_routes_one_driver_uidx'
  ) AND NOT EXISTS (
    SELECT 1 FROM transport_routes WHERE driver_id IS NOT NULL GROUP BY driver_id HAVING count(*) > 1
  ) THEN
    CREATE UNIQUE INDEX transport_routes_one_driver_uidx
      ON transport_routes (driver_id) WHERE driver_id IS NOT NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes WHERE indexname = 'transport_routes_one_vehicle_uidx'
  ) AND NOT EXISTS (
    SELECT 1 FROM transport_routes WHERE vehicle_id IS NOT NULL GROUP BY vehicle_id HAVING count(*) > 1
  ) THEN
    CREATE UNIQUE INDEX transport_routes_one_vehicle_uidx
      ON transport_routes (vehicle_id) WHERE vehicle_id IS NOT NULL;
  END IF;
END $$;
