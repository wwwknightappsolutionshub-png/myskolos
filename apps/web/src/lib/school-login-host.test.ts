import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  hostnameFromHostHeader,
  isBareLoopbackHost,
  schoolLoginErrorMessage,
} from './school-login-host.js';

test('bare loopback hosts cannot pick a school', () => {
  assert.equal(isBareLoopbackHost('127.0.0.1'), true);
  assert.equal(isBareLoopbackHost('localhost'), true);
  assert.equal(isBareLoopbackHost('accept-a.lab.localhost'), false);
});

test('host header strips port', () => {
  assert.equal(hostnameFromHostHeader('accept-a.lab.localhost:3000'), 'accept-a.lab.localhost');
});

test('TENANT_UNKNOWN is not treated as a wrong password', () => {
  const msg = schoolLoginErrorMessage('TENANT_UNKNOWN', false, '127.0.0.1');
  assert.match(msg, /not tied to a school host/i);
  assert.doesNotMatch(msg, /Check your email and password/);
});

test('CSRF and network failures are not treated as a wrong password', () => {
  assert.match(schoolLoginErrorMessage('CSRF'), /security token/i);
  assert.match(schoolLoginErrorMessage('NETWORK'), /reach the sign-in service/i);
});

test('lab AUTH_FAILED explains OD-02 same-email and credentials file, not totpSecret', () => {
  const msg = schoolLoginErrorMessage('AUTH_FAILED', false, 'accept-a.lab.localhost');
  assert.match(msg, /different password/i);
  assert.match(msg, /credentials\.json/);
  assert.match(msg, /totpSecret/);
});
