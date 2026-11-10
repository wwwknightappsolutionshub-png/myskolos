import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openSecret, sealSecret, deriveAppEncryptionKey } from '../crypto-secret.js';
import { generateTotpCodeForTests } from '../mfa.js';

test('APP_ENCRYPTION_KEY derives stably and seals/opens TOTP secrets', () => {
  const key = 'local_only_replace_with_32_byte_base64_key';
  const a = deriveAppEncryptionKey(key);
  const b = deriveAppEncryptionKey(key);
  assert.equal(a.length, 32);
  assert.deepEqual(a, b);

  const sealed = sealSecret('JBSWY3DPEHPK3PXP', key);
  assert.match(sealed, /^v1\$/);
  assert.equal(openSecret(sealed, key), 'JBSWY3DPEHPK3PXP');
  assert.throws(() => openSecret(sealed, 'different-local-key-material!!'));
});

test('deriveAppEncryptionKey fails closed on short material', () => {
  assert.throws(() => deriveAppEncryptionKey('short'));
});

test('generateTotpCodeForTests returns six digits', () => {
  const code = generateTotpCodeForTests('JBSWY3DPEHPK3PXP');
  assert.match(code, /^\d{6}$/);
});
