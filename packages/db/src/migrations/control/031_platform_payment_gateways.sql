-- Phase A (2026-12-17): platform payment gateway credentials (control plane only).
-- Secrets encrypted at rest (v1$ AES-GCM). Plaintext never returned on GET.

CREATE TABLE IF NOT EXISTS platform_payment_gateways (
  id UUID PRIMARY KEY,
  provider TEXT NOT NULL,
  mode TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'disabled',
  api_secret_ciphertext TEXT,
  public_key TEXT,
  webhook_secret_ciphertext TEXT,
  is_default BOOLEAN NOT NULL DEFAULT false,
  last_test_at TIMESTAMPTZ,
  last_test_outcome TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by_platform_account_id UUID REFERENCES platform_accounts(id),
  CONSTRAINT platform_payment_gateways_provider_check CHECK (
    provider IN ('bachs', 'flutterwave', 'stripe', 'nomba')
  ),
  CONSTRAINT platform_payment_gateways_mode_check CHECK (mode IN ('test', 'live')),
  CONSTRAINT platform_payment_gateways_status_check CHECK (
    status IN ('disabled', 'ready', 'test_failed')
  ),
  CONSTRAINT platform_payment_gateways_unique_provider_mode UNIQUE (provider, mode)
);

CREATE UNIQUE INDEX IF NOT EXISTS platform_payment_gateways_one_default_idx
  ON platform_payment_gateways ((true))
  WHERE is_default = true;