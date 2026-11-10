import assert from 'node:assert/strict';
import test from 'node:test';
import {
  composePrimaryHost,
  normalizePrimaryHost,
  primaryHostHasSchoolLabel,
} from '../provisioning.js';

test('composePrimaryHost uses .test.localhost for Target A suffix', () => {
  assert.equal(composePrimaryHost('Ajayi Crowther', '.localhost'), 'ajayi-crowther.test.localhost');
  assert.equal(composePrimaryHost('ajayi', '.localhost'), 'ajayi.test.localhost');
});

test('primaryHostHasSchoolLabel rejects bare and leading-dot hosts', () => {
  assert.equal(primaryHostHasSchoolLabel('.test.localhost', '.localhost'), false);
  assert.equal(primaryHostHasSchoolLabel('.localhost', '.localhost'), false);
  assert.equal(primaryHostHasSchoolLabel('ajayi.test.localhost', '.localhost'), true);
});

test('normalizePrimaryHost heals bare suffix using slug', () => {
  assert.equal(
    normalizePrimaryHost({
      primaryHost: '.test.localhost',
      slug: 'ajayi',
      trustedHostSuffix: '.localhost',
    }),
    'ajayi.test.localhost',
  );
  assert.equal(
    normalizePrimaryHost({
      primaryHost: '',
      slug: 'ajayi-crowther',
      trustedHostSuffix: '.localhost',
    }),
    'ajayi-crowther.test.localhost',
  );
});

test('normalizePrimaryHost does not rewrite foreign hosts', () => {
  assert.equal(
    normalizePrimaryHost({
      primaryHost: 'evil.example.com',
      slug: 'ajayi',
      trustedHostSuffix: '.localhost',
    }),
    'evil.example.com',
  );
});
