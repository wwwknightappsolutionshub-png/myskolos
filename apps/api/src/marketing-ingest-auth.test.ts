import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  marketingIngestSecretMatches,
  resolveMarketingContactIngestSecret,
} from './marketing-ingest-auth.js';

test('resolveMarketingContactIngestSecret rejects short values', () => {
  assert.equal(resolveMarketingContactIngestSecret({ MARKETING_CONTACT_INGEST_SECRET: 'short' }), null);
  assert.ok(
    resolveMarketingContactIngestSecret({
      MARKETING_CONTACT_INGEST_SECRET: 'abcdefghijklmnopqrstuvwxyz123456',
    }),
  );
});

test('marketingIngestSecretMatches is timing-safe on length mismatch', () => {
  const secret = 'abcdefghijklmnopqrstuvwxyz123456';
  assert.equal(marketingIngestSecretMatches(secret, secret), true);
  assert.equal(marketingIngestSecretMatches(`${secret}x`, secret), false);
  assert.equal(marketingIngestSecretMatches(undefined, secret), false);
});