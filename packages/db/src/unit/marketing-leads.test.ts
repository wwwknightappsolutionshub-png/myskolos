import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canonicalMarketingEmail,
  sanitizeMarketingPhoneField,
  sanitizeMarketingTextField,
} from '../marketing-contact-validation.js';
import { marketingLeadWelcomeReceiptKey } from '../marketing-leads.js';

test('canonicalMarketingEmail rejects plus aliases', () => {
  assert.equal(canonicalMarketingEmail('user+1@mail.com'), null);
  assert.equal(canonicalMarketingEmail('user@mail.com'), 'user@mail.com');
});

test('canonicalMarketingEmail rejects non-ASCII local parts', () => {
  assert.equal(canonicalMarketingEmail('üser@mail.com'), null);
});

test('sanitizeMarketingTextField strips non-ASCII', () => {
  assert.equal(sanitizeMarketingTextField('Café Nigeria', { min: 2, max: 120 }), 'Caf Nigeria');
  assert.equal(sanitizeMarketingTextField('AB', { min: 2, max: 120 }), 'AB');
});

test('sanitizeMarketingTextField rejects angle brackets', () => {
  assert.equal(sanitizeMarketingTextField('<script>', { min: 2, max: 120 }), null);
});

test('sanitizeMarketingPhoneField accepts Nigerian-style numbers', () => {
  assert.equal(sanitizeMarketingPhoneField('08012345678', { max: 24 }), '08012345678');
  assert.equal(sanitizeMarketingPhoneField('', { max: 24 }), '');
});

test('sanitizeMarketingPhoneField rejects letters', () => {
  assert.equal(sanitizeMarketingPhoneField('077777fggggggss2342', { max: 24 }), null);
});

test('marketingLeadWelcomeReceiptKey is unique per claimed send instant', () => {
  const email = 'user@school.test';
  assert.notEqual(
    marketingLeadWelcomeReceiptKey(email, 1_700_000_000_000),
    marketingLeadWelcomeReceiptKey(email, 1_700_000_000_001),
  );
});