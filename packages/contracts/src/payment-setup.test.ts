import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PaymentSetupActSchema,
  PaymentSetupBankSchema,
  PaymentSetupRequestSchema,
} from './payment-setup.js';

test('bank schema requires a 10-digit Nigerian account number', () => {
  const ok = PaymentSetupBankSchema.safeParse({
    bankName: 'Zenith Bank',
    accountName: 'Beacon Academy',
    accountNumber: '0123456789',
    showToParents: true,
  });
  assert.equal(ok.success, true);
  const bad = PaymentSetupBankSchema.safeParse({
    bankName: 'Zenith Bank',
    accountName: 'Beacon Academy',
    accountNumber: '12345',
  });
  assert.equal(bad.success, false);
});

test('request schema requires contact email, phone, and 10-digit settlement account', () => {
  const ok = PaymentSetupRequestSchema.safeParse({
    businessName: 'Beacon Academy',
    requestBank: 'GTBank',
    requestAccountNumber: '0123456789',
    requestAccountName: 'Beacon Academy',
    financeContact: 'Ada Okonkwo',
    contactEmail: 'owner@example.test',
    contactPhone: '08123456789',
    bankName: 'Zenith Bank',
    accountName: 'Beacon Academy',
    accountNumber: '0123456789',
  });
  assert.equal(ok.success, true);
  const bad = PaymentSetupRequestSchema.safeParse({
    businessName: 'Beacon Academy',
    requestBank: 'GTBank',
    requestAccountNumber: '0123456789',
    requestAccountName: 'Beacon Academy',
    financeContact: 'Ada',
    contactEmail: 'not-an-email',
    contactPhone: '08123456789',
  });
  assert.equal(bad.success, false);
});

test('act schema accepts operator statuses only', () => {
  assert.equal(PaymentSetupActSchema.safeParse({ status: 'acknowledged' }).success, true);
  assert.equal(PaymentSetupActSchema.safeParse({ status: 'enabled' }).success, false);
});
