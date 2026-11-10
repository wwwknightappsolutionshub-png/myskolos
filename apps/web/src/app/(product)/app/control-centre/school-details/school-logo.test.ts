import assert from 'node:assert/strict';
import { test } from 'node:test';
import { schoolLogoSrc, validateSchoolLogoFile } from './school-logo';

test('school logo preview prefers the local file, then the saved document', () => {
  assert.equal(schoolLogoSrc(null, null), null);
  assert.equal(
    schoolLogoSrc('11111111-1111-4111-8111-111111111111', null),
    '/api/v1/documents/11111111-1111-4111-8111-111111111111/download',
  );
  assert.equal(
    schoolLogoSrc('11111111-1111-4111-8111-111111111111', 'blob:logo'),
    'blob:logo',
  );
});

test('school logo upload rejects non-images and oversized files', () => {
  const png = { type: 'image/png', size: 1200 } as File;
  const pdf = { type: 'application/pdf', size: 1200 } as File;
  const huge = { type: 'image/jpeg', size: 3 * 1024 * 1024 } as File;
  assert.equal(validateSchoolLogoFile(png), null);
  assert.match(validateSchoolLogoFile(pdf) ?? '', /PNG, JPEG, or WebP/);
  assert.match(validateSchoolLogoFile(huge) ?? '', /2 MB/);
});
