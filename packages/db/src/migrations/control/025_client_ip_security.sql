-- Global client IP blocks (route probing, repeated auth failures).
CREATE TABLE IF NOT EXISTS client_ip_blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_ip INET NOT NULL,
  reason TEXT NOT NULL,
  blocked_until TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS client_ip_blocks_active_idx
  ON client_ip_blocks (client_ip, blocked_until DESC);

CREATE TABLE IF NOT EXISTS client_ip_route_probe_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_ip INET NOT NULL,
  request_path TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS client_ip_route_probe_lookup_idx
  ON client_ip_route_probe_attempts (client_ip, created_at DESC);