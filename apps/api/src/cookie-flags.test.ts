import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cookieSecureForEnv } from './cookie-flags.js';

test('cookie Secure is required in production', () => {
  assert.equal(
    cookieSecureForEnv({
      nodeEnv: 'production',
      appPublicUrl: 'http://127.0.0.1:3000',
    }),
    true,
  );
});

test('cookie Secure is off for local loopback non-production', () => {
  assert.equal(
    cookieSecureForEnv({
      nodeEnv: 'test',
      appPublicUrl: 'http://127.0.0.1:3000',
    }),
    false,
  );
  assert.equal(
    cookieSecureForEnv({
      nodeEnv: 'development',
      appPublicUrl: 'http://localhost:3000',
    }),
    false,
  );
});

test('cookie Secure is on for non-loopback even outside production', () => {
  assert.equal(
    cookieSecureForEnv({
      nodeEnv: 'development',
      appPublicUrl: 'https://school.example.test',
    }),
    true,
  );
});
