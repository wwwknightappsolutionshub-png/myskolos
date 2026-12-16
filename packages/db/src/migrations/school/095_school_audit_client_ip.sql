-- Optional client address on the existing school audit row.
-- Older rows stay valid with a null address. Nothing backfills them.

ALTER TABLE school_audit_events
  ADD COLUMN IF NOT EXISTS client_ip INET;

CREATE OR REPLACE FUNCTION school_audit_capture_client_ip()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  raw TEXT;
BEGIN
  raw := NULLIF(current_setting('myskolos.client_ip', true), '');
  IF raw IS NULL THEN
    NEW.client_ip := NULL;
  ELSE
    BEGIN
      NEW.client_ip := raw::inet;
    EXCEPTION
      WHEN invalid_text_representation THEN
        NEW.client_ip := NULL;
    END;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS school_audit_capture_client_ip_trg ON school_audit_events;
CREATE TRIGGER school_audit_capture_client_ip_trg
  BEFORE INSERT ON school_audit_events
  FOR EACH ROW
  EXECUTE PROCEDURE school_audit_capture_client_ip();
