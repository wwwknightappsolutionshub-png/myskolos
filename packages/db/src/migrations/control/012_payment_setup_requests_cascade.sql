-- Allow tenant teardown (lab + offboarding) to drop payment-setup request rows.
ALTER TABLE tenant_payment_setup_requests
  DROP CONSTRAINT IF EXISTS tenant_payment_setup_requests_tenant_id_fkey;

ALTER TABLE tenant_payment_setup_requests
  ADD CONSTRAINT tenant_payment_setup_requests_tenant_id_fkey
  FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE;
