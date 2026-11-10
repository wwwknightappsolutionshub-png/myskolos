import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  channelDeliveryPermitted,
  channelUiStatus,
  maskE164,
  NAMED_PROVIDER_APPROVED,
  normalizeWhatsAppE164,
} from '../channel-availability.js';

const base = {
  globalEnabled: true,
  platformAllowsSchool: true,
  schoolEnabled: true,
  providerApproved: false,
  providerConfigured: true,
  labAdapter: true,
};

test('channel status follows platform, then school, then configuration', () => {
  assert.equal(channelUiStatus({ ...base, globalEnabled: false }), 'platform_unavailable');
  assert.equal(
    channelUiStatus({ ...base, platformAllowsSchool: false }),
    'disabled_by_platform_for_school',
  );
  assert.equal(channelUiStatus({ ...base, schoolEnabled: false }), 'disabled_by_school');
  assert.equal(channelUiStatus({ ...base, providerError: true }), 'provider_error');
  assert.equal(
    channelUiStatus({ ...base, numberVerification: 'pending' }),
    'pending_provider_verification',
  );
  assert.equal(channelUiStatus(base), 'awaiting_configuration');
  assert.equal(
    channelUiStatus({ ...base, providerApproved: true, labAdapter: false }),
    'connected_active',
  );
});

test('a school switch cannot override a platform block', () => {
  assert.equal(channelDeliveryPermitted({ ...base, globalEnabled: false, schoolEnabled: true }), false);
  assert.equal(
    channelDeliveryPermitted({ ...base, platformAllowsSchool: false, schoolEnabled: true }),
    false,
  );
});

test('lab outbox may capture without claiming a connected vendor', () => {
  assert.equal(NAMED_PROVIDER_APPROVED.email, false);
  assert.equal(channelDeliveryPermitted(base), true);
  assert.equal(channelUiStatus(base), 'awaiting_configuration');
  assert.equal(
    channelDeliveryPermitted({ ...base, labAdapter: false, providerApproved: false }),
    false,
  );
});

test('WhatsApp numbers are international and masked', () => {
  assert.equal(normalizeWhatsAppE164('+234 803 123 4567'), '+2348031234567');
  assert.equal(normalizeWhatsAppE164('08031234567'), null);
  assert.equal(maskE164('+2348031234567'), '+234••••4567');
});
