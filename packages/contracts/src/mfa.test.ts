import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  mfaChallengeRecoverySchema,
  mfaChallengeTotpSchema,
  mfaEnrollConfirmSchema,
  mfaOpenApiPaths,
} from './mfa.js';

test('MFA schemas accept valid TOTP and recovery codes', () => {
  assert.equal(mfaEnrollConfirmSchema.parse({ code: '123456' }).code, '123456');
  assert.equal(mfaChallengeTotpSchema.parse({ code: '000000' }).code, '000000');
  assert.equal(
    mfaChallengeRecoverySchema.parse({ recoveryCode: 'ABCD-EFGH' }).recoveryCode,
    'ABCD-EFGH',
  );
});

test('MFA schemas reject secrets-shaped or malformed payloads', () => {
  assert.throws(() => mfaEnrollConfirmSchema.parse({ code: '12345' }));
  assert.throws(() => mfaEnrollConfirmSchema.parse({ code: 'abcdef' }));
  assert.throws(() => mfaChallengeTotpSchema.parse({ code: '123456', secret: 'x' }));
  assert.throws(() => mfaChallengeRecoverySchema.parse({ recoveryCode: 'plaintext' }));
});

test('MFA OpenAPI path catalogue includes enroll, challenge and admin reset', () => {
  assert.ok(mfaOpenApiPaths['/api/v1/auth/mfa/enroll/start']);
  assert.ok(mfaOpenApiPaths['/api/v1/auth/mfa/challenge']);
  assert.ok(mfaOpenApiPaths['/api/v1/auth/mfa/admin/reset']);
});
