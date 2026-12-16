CREATE TABLE IF NOT EXISTS platform_auth_ip_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_ip INET NOT NULL,
  endpoint TEXT NOT NULL,
  success BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS platform_auth_ip_attempts_lookup_idx
  ON platform_auth_ip_attempts (client_ip, endpoint, created_at DESC);