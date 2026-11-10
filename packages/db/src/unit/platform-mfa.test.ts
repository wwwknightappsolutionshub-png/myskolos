import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sealSecret, openSecret } from '../crypto-secret.js';
import { generatePlatformTotpCodeForTests, PLATFORM_ISSUER } from '../platform-mfa.js';
import { Secret, TOTP } from 'otpauth';

test('platform TOTP codes validate with platform issuer parameters', () => {
  const secret = new Secret({ size: 20 });
  const code = generatePlatformTotpCodeForTests(secret.base32);
  const totp = new TOTP({
    issuer: PLATFORM_ISSUER,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret,
  });
  assert.notEqual(totp.validate({ token: code, window: 1 }), null);
});

test('platform MFA secrets seal/open with APP_ENCRYPTION_KEY material', () => {
  const key = 'local_only_platform_mfa_test_key';
  const sealed = sealSecret('JBSWY3DPEHPK3PXP', key);
  assert.equal(openSecret(sealed, key), 'JBSWY3DPEHPK3PXP');
  assert.doesNotMatch(sealed, /JBSWY3DPEHPK3PXP/);
});
