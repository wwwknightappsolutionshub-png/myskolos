import assert from 'node:assert/strict';
import test from 'node:test';
import { APPROVED_HERO_V6, isLegacyHeroHeading, MYSKOLOS_TAGLINE } from './hero-v6-defaults';

test('approved hero v6 rejects legacy fees/results/families headline', () => {
  assert.equal(isLegacyHeroHeading('Fees, results, families.', 'One school record.'), true);
  assert.equal(
    isLegacyHeroHeading(APPROVED_HERO_V6.lineOne, APPROVED_HERO_V6.lineTwo),
    false,
  );
});

test('brand tagline is unified record wording', () => {
  assert.match(MYSKOLOS_TAGLINE, /One School\. One Record Unified/i);
});