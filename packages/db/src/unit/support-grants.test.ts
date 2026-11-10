import assert from 'node:assert/strict';
import test from 'node:test';
import { TenantAccessError } from '../errors.js';
import {
  SUPPORT_DATA_DOMAINS,
  addBusinessDays,
  parseSupportDataDomains,
} from '../support-grants.js';

test('parseSupportDataDomains accepts allowlisted domains', () => {
  const domains = parseSupportDataDomains(['tenant_operations', 'finance', 'finance']);
  assert.deepEqual(domains, ['tenant_operations', 'finance']);
  assert.ok(SUPPORT_DATA_DOMAINS.includes('tenant_operations'));
});

test('parseSupportDataDomains rejects empty and unknown domains', () => {
  assert.throws(
    () => parseSupportDataDomains([]),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'GRANT_SCOPE_INVALID',
  );
  assert.throws(
    () => parseSupportDataDomains(['not_a_domain']),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'GRANT_SCOPE_INVALID',
  );
});

test('addBusinessDays skips Saturday and Sunday', () => {
  // Friday 2026-10-23 → +1 business day = Monday 2026-10-26
  const friday = new Date(Date.UTC(2026, 9, 23, 12, 0, 0));
  const next = addBusinessDays(friday, 1);
  assert.equal(next.toISOString().slice(0, 10), '2026-10-26');
  assert.equal(next.getUTCDay(), 1);
});
