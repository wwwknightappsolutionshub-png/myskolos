import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertProviderSecretRef, centreChannelStatus } from '../provider-integrations.js';

test('sample and untested providers are never connected and active', () => {
  assert.equal(
    centreChannelStatus({
      globalEnabled: true,
      platformAllowsSchool: true,
      schoolEnabled: true,
      configStatus: 'awaiting_configuration',
      isSample: true,
      testMode: true,
      activationStatus: 'inactive',
    }),
    'awaiting_configuration',
  );
  assert.equal(
    centreChannelStatus({
      globalEnabled: false,
      platformAllowsSchool: false,
      schoolEnabled: false,
      configStatus: 'awaiting_configuration',
      isSample: true,
      testMode: true,
      activationStatus: 'inactive',
    }),
    'platform_unavailable',
  );
  assert.equal(
    centreChannelStatus({
      globalEnabled: true,
      platformAllowsSchool: false,
      schoolEnabled: false,
      configStatus: 'awaiting_configuration',
      isSample: false,
      testMode: false,
      activationStatus: 'inactive',
    }),
    'disabled_by_platform_for_school',
  );
  assert.equal(
    centreChannelStatus({
      globalEnabled: true,
      platformAllowsSchool: true,
      schoolEnabled: true,
      configStatus: 'awaiting_configuration',
      isSample: false,
      testMode: true,
      activationStatus: 'inactive',
      numberPending: true,
    }),
    'pending_provider_verification',
  );
  assert.equal(
    centreChannelStatus({
      globalEnabled: true,
      platformAllowsSchool: true,
      schoolEnabled: true,
      configStatus: 'suspended',
      isSample: false,
      testMode: false,
      activationStatus: 'suspended',
    }),
    'provider_error',
  );
});

test('secret references must be env, file, or the local test adapter', () => {
  assert.doesNotThrow(() => assertProviderSecretRef('env:EMAIL_SECRET'));
  assert.doesNotThrow(() => assertProviderSecretRef('test:synthetic'));
  assert.throws(() => assertProviderSecretRef('super-secret-password'), /secret reference/);
});
