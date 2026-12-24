import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  consumeContactRateLimit,
  CONTACT_HONEYPOT_FIELD,
  isContactHoneypotTripped,
  isMarketingContactOriginAllowed,
  validateContactInput,
  validateEarlyAccessInput,
} from './marketing-contact';

test('isContactHoneypotTripped detects filled honeypot', () => {
  assert.equal(isContactHoneypotTripped({ [CONTACT_HONEYPOT_FIELD]: '' }), false);
  assert.equal(isContactHoneypotTripped({ [CONTACT_HONEYPOT_FIELD]: 'https://spam.test' }), true);
});

test('validateContactInput accepts a complete inquiry', () => {
  const r = validateContactInput({
    name: 'Ada Okonkwo',
    email: 'ada@school.example',
    organisation: 'Example Academy',
    message: 'We would like to evaluate MySkolOS for our secondary school.',
  });
  assert.equal(r.ok, true);
});

test('validateContactInput rejects plus-alias emails', () => {
  const r = validateContactInput({
    name: 'Ada Okonkwo',
    email: 'ada+test@school.example',
    organisation: 'Example Academy',
    message: 'We would like to evaluate MySkolOS for our secondary school.',
  });
  assert.equal(r.ok, false);
  if (!r.ok) assert.ok(r.fieldErrors.email);
});

test('validateContactInput rejects short message and bad email', () => {
  const r = validateContactInput({
    name: 'A',
    email: 'not-an-email',
    organisation: 'X',
    message: 'short',
  });
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.ok(r.fieldErrors.name);
    assert.ok(r.fieldErrors.email);
    assert.ok(r.fieldErrors.message);
  }
});

test('isMarketingContactOriginAllowed honours allowlist in production', () => {
  const prev = { ...process.env };
  process.env.NODE_ENV = 'production';
  process.env.APP_PUBLIC_URL = 'https://myskolos.com';
  process.env.WEB_ORIGIN_ALLOWLIST = 'https://myskolos.com';
  try {
    const allowed = new Request('https://myskolos.com/api/marketing/contact', {
      method: 'POST',
      headers: { origin: 'https://myskolos.com' },
    });
    assert.equal(isMarketingContactOriginAllowed(allowed), true);
    const denied = new Request('https://myskolos.com/api/marketing/contact', {
      method: 'POST',
      headers: { origin: 'https://evil.example' },
    });
    assert.equal(isMarketingContactOriginAllowed(denied), false);
  } finally {
    process.env = prev;
  }
});

test('validateEarlyAccessInput rejects invalid whatsapp characters', () => {
  const r = validateEarlyAccessInput({
    email: 'ops@school.example',
    whatsapp: '077777fggggggss2342',
  });
  assert.equal(r.ok, false);
  if (!r.ok) assert.ok(r.fieldErrors.whatsapp);
});

test('validateEarlyAccessInput accepts email-only signup', () => {
  const r = validateEarlyAccessInput({
    email: 'ops@school.example',
    whatsapp: '',
  });
  assert.equal(r.ok, true);
});

test('consumeContactRateLimit blocks after burst', () => {
  const key = `test-${Date.now()}-${Math.random()}`;
  for (let i = 0; i < 5; i += 1) {
    assert.equal(consumeContactRateLimit(key), true);
  }
  assert.equal(consumeContactRateLimit(key), false);
});
