import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPlatformMfaBreakGlassAllowed } from './break-glass-policy.js';

test('break-glass allowed outside production without flag', () => {
  assert.equal(
    isPlatformMfaBreakGlassAllowed({ NODE_ENV: 'development' }),
    true,
  );
  assert.equal(isPlatformMfaBreakGlassAllowed({ NODE_ENV: 'test' }), true);
});

test('break-glass denied in production without ALLOW_PLATFORM_MFA_BREAK_GLASS=1', () => {
  assert.equal(
    isPlatformMfaBreakGlassAllowed({ NODE_ENV: 'production' }),
    false,
  );
  assert.equal(
    isPlatformMfaBreakGlassAllowed({
      NODE_ENV: 'production',
      ALLOW_PLATFORM_MFA_BREAK_GLASS: '0',
    }),
    false,
  );
});

test('break-glass allowed in production only with explicit flag', () => {
  assert.equal(
    isPlatformMfaBreakGlassAllowed({
      NODE_ENV: 'production',
      ALLOW_PLATFORM_MFA_BREAK_GLASS: '1',
    }),
    true,
  );
});
