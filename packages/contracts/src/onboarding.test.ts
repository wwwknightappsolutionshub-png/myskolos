import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ProvisionSchoolRequestSchema,
  ProvisionSchoolResponseSchema,
  onboardingOpenApiPaths,
} from './onboarding.js';

test('provision request rejects empty host and accepts synthetic localhost host', () => {
  assert.throws(() => ProvisionSchoolRequestSchema.parse({ displayName: 'X', primaryHost: '' }));
  const ok = ProvisionSchoolRequestSchema.parse({
    displayName: 'Demo Academy',
    slug: 'demo-academy',
    primaryHost: 'demo-academy.test.localhost',
  });
  assert.equal(ok.primaryHost, 'demo-academy.test.localhost');
});

test('provision response requires ACTIVE-capable lifecycle enum', () => {
  const parsed = ProvisionSchoolResponseSchema.parse({
    tenantId: '11111111-1111-4111-8111-111111111111',
    slug: 'demo-academy',
    primaryHost: 'demo-academy.test.localhost',
    lifecycleState: 'ACTIVE',
    schemaVersion: 1,
  });
  assert.equal(parsed.lifecycleState, 'ACTIVE');
});

test('onboarding OpenAPI paths declare fail-closed activation contract', () => {
  assert.ok(onboardingOpenApiPaths['/api/v1/onboarding/schools'].post);
  assert.match(
    onboardingOpenApiPaths['/api/v1/onboarding/schools'].post.description,
    /Never accepts client DB connection fields/,
  );
});
