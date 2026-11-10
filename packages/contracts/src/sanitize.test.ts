import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  sanitizeCode,
  sanitizeEmail,
  sanitizePhone,
  sanitizeText,
  stripControlChars,
} from './sanitize.js';
import { SchoolProfilePatchSchema } from './school-setup.js';

test('stripControlChars removes NUL and other controls', () => {
  assert.equal(stripControlChars('Vi\u0000ctory'), 'Victory');
});

test('sanitizeCode uppercases and strips invalid chars', () => {
  assert.equal(sanitizeCode(' vs s! ', 32), 'VSS');
  assert.equal(sanitizeCode('vic-01', 32), 'VIC-01');
});

test('sanitizePhone keeps dialling punctuation only', () => {
  assert.equal(sanitizePhone(' +234 801 234 5678 '), '+234 801 234 5678');
  assert.equal(sanitizePhone('call-me<script>'), null);
});

test('sanitizeEmail lowercases', () => {
  assert.equal(sanitizeEmail(' Admin@School.NG '), 'admin@school.ng');
});

test('sanitizeText collapses whitespace', () => {
  assert.equal(sanitizeText('  Victory   Schools  ', 200), 'Victory Schools');
});

test('SchoolProfilePatchSchema sanitizes and rejects bad code', () => {
  const ok = SchoolProfilePatchSchema.parse({
    displayName: '  Victory  Schools ',
    schoolCode: 'vss-1',
    phone: '+2348012345678',
    email: 'Office@Victory.ng',
  });
  assert.equal(ok.displayName, 'Victory Schools');
  assert.equal(ok.schoolCode, 'VSS-1');
  assert.equal(ok.email, 'office@victory.ng');

  assert.throws(() =>
    SchoolProfilePatchSchema.parse({
      displayName: 'Demo',
      schoolCode: '!!!',
    }),
  );
});
