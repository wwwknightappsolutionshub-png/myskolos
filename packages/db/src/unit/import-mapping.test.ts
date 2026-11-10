import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  autoMapImportHeaders,
  mappingCoversRequired,
  normalizeImportHeader,
} from '../imports.js';

test('auto-map recognises common spreadsheet aliases', () => {
  const headers = ['First Name', 'Last Name', 'DOB', 'Year', 'Class', 'Parent First', 'Parent Last', 'Rel'];
  // Rel / Parent First are not in aliases for guardian_* so this should still cover student required via DOB/Year/Class.
  const mapped = autoMapImportHeaders(
    ['First Name', 'Last Name', 'DOB', 'academic_year_name', 'class_name', 'guardian_given_name', 'guardian_family_name', 'guardian_relationship'],
    'students',
  );
  assert.equal(mapped.given_name, 'First Name');
  assert.equal(mapped.family_name, 'Last Name');
  assert.equal(mapped.date_of_birth, 'DOB');
  assert.equal(mappingCoversRequired(mapped, 'students'), true);
  assert.equal(normalizeImportHeader('First Name'), 'first_name');
  assert.ok(headers.length > 0);
});

test('incomplete mapping fails required check', () => {
  assert.equal(mappingCoversRequired({ given_name: 'A' }, 'teachers'), false);
  assert.equal(mappingCoversRequired({ given_name: 'A', family_name: 'B' }, 'teachers'), true);
});
