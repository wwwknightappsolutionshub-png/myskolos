import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_SUBJECTS } from '../academics.js';

test('default subjects have unique codes within length limits', () => {
  const codes = DEFAULT_SUBJECTS.map((s) => s.code.toLowerCase());
  assert.equal(new Set(codes).size, codes.length);
  for (const s of DEFAULT_SUBJECTS) {
    assert.ok(s.code.length >= 1 && s.code.length <= 32, s.code);
    assert.ok(s.name.length >= 1 && s.name.length <= 120, s.name);
    assert.ok(s.subjectGroup.length > 0, s.code);
  }
});

test('default subjects cover Wikipedia/NERDC fundamentals for KG–SSS ladder', () => {
  const byCode = new Map(DEFAULT_SUBJECTS.map((s) => [s.code, s]));
  for (const code of [
    'LITCY',
    'NUM',
    'ENG',
    'ENGST',
    'MATH',
    'GMAT',
    'PHE',
    'CIVIC',
    'SOST',
    'COMP',
    'BSCI',
    'BST',
    'ISCI',
    'BIO',
    'CHEM',
    'PHY',
    'CRS',
    'IS',
    'HAU',
    'IGB',
    'YOR',
    'FRE',
    'AGR',
    'HECO',
    'CCA',
    'ECO',
    'GOV',
    'BSTU',
  ]) {
    assert.ok(byCode.has(code), `missing ${code}`);
  }
  assert.ok(DEFAULT_SUBJECTS.length >= 45);
  const groups = new Set(DEFAULT_SUBJECTS.map((s) => s.subjectGroup));
  for (const g of [
    'Early years',
    'Core',
    'Languages',
    'Sciences',
    'Humanities',
    'Business',
    'Arts',
    'Technology',
    'Trade',
    'Religious',
  ]) {
    assert.ok(groups.has(g), `missing group ${g}`);
  }
});
