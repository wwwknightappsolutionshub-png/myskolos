import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Request } from 'express';
import {
  isProvisioningCsrfExempt,
  provisioningKeyMatches,
  resolveTenantProvisioningSecret,
} from './provisioning-auth.js';

const secret = 'test_tenant_provisioning_secret_min_32';

function mockReq(
  overrides: Partial<{
    path: string;
    method: string;
    header: string | undefined;
  }> = {},
): Request {
  return {
    path: overrides.path ?? '/api/v1/onboarding/schools',
    method: overrides.method ?? 'POST',
    headers: {
      'x-myskolos-provisioning-key': overrides.header,
    },
  } as Request;
}

test('resolveTenantProvisioningSecret rejects short values', () => {
  assert.equal(resolveTenantProvisioningSecret({ TENANT_PROVISIONING_SECRET: 'short' }), null);
  assert.equal(resolveTenantProvisioningSecret({ TENANT_PROVISIONING_SECRET: secret }), secret);
});

test('provisioningKeyMatches uses timing-safe compare', () => {
  const req = mockReq({ header: secret });
  assert.equal(provisioningKeyMatches(req, secret), true);
  assert.equal(provisioningKeyMatches(mockReq({ header: `${secret}x` }), secret), false);
  assert.equal(provisioningKeyMatches(mockReq({ header: undefined }), secret), false);
});

test('isProvisioningCsrfExempt requires valid onboarding path and key', () => {
  const env = { TENANT_PROVISIONING_SECRET: secret };
  const prev = process.env.TENANT_PROVISIONING_SECRET;
  process.env.TENANT_PROVISIONING_SECRET = secret;
  try {
    assert.equal(isProvisioningCsrfExempt(mockReq({ header: secret })), true);
    assert.equal(isProvisioningCsrfExempt(mockReq({ header: 'wrong_key_value_padding_32chars' })), false);
    assert.equal(
      isProvisioningCsrfExempt(mockReq({ path: '/api/v1/auth/session', header: secret })),
      false,
    );
    assert.equal(isProvisioningCsrfExempt(mockReq({ method: 'GET', header: secret })), false);
  } finally {
    if (prev === undefined) delete process.env.TENANT_PROVISIONING_SECRET;
    else process.env.TENANT_PROVISIONING_SECRET = prev;
  }
  void env;
});