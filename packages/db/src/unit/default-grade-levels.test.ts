import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareClassLadderNames, DEFAULT_GRADE_LEVELS } from '../academics.js';

test('default grade ladder matches KG1–SSS3 attachment order', () => {
  assert.equal(DEFAULT_GRADE_LEVELS.length, 14);
  assert.deepEqual(
    DEFAULT_GRADE_LEVELS.map((g) => g.code),
    [
      'kg1',
      'kg2',
      'pri1',
      'pri2',
      'pri3',
      'pri4',
      'pri5',
      'pri6',
      'jss1',
      'jss2',
      'jss3',
      'sss1',
      'sss2',
      'sss3',
    ],
  );
  assert.deepEqual(
    DEFAULT_GRADE_LEVELS.map((g) => g.sequenceNo),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14],
  );
  assert.equal(DEFAULT_GRADE_LEVELS[0]?.educationStage, 'KG');
  assert.equal(DEFAULT_GRADE_LEVELS[0]?.displayName, 'KG 1');
  assert.equal(DEFAULT_GRADE_LEVELS[13]?.educationStage, 'SSS');
  assert.equal(DEFAULT_GRADE_LEVELS[13]?.displayName, 'SSS 3');
});

test('default A-arm codes/names follow attachment pattern', () => {
  assert.deepEqual(
    DEFAULT_GRADE_LEVELS.map((g) => `${g.code}-a`),
    [
      'kg1-a',
      'kg2-a',
      'pri1-a',
      'pri2-a',
      'pri3-a',
      'pri4-a',
      'pri5-a',
      'pri6-a',
      'jss1-a',
      'jss2-a',
      'jss3-a',
      'sss1-a',
      'sss2-a',
      'sss3-a',
    ],
  );
  assert.deepEqual(
    DEFAULT_GRADE_LEVELS.map((g) => `${g.displayName}A`),
    [
      'KG 1A',
      'KG 2A',
      'Primary 1A',
      'Primary 2A',
      'Primary 3A',
      'Primary 4A',
      'Primary 5A',
      'Primary 6A',
      'JSS 1A',
      'JSS 2A',
      'JSS 3A',
      'SSS 1A',
      'SSS 2A',
      'SSS 3A',
    ],
  );
});

test('class display order is KG → Primary → JSS → SSS', () => {
  const shuffled = [
    'JSS 1',
    'SSS 3',
    'KG1',
    'Pri 2',
    'Primary 1',
    'KG 2',
    'JSS 2',
    'SSS 1',
    'Pri 6',
    'JSS 3',
    'SSS 2',
    'Pri 3',
    'Pri 4',
    'Pri 5',
  ];
  const ordered = [...shuffled].sort(compareClassLadderNames);
  assert.deepEqual(ordered, [
    'KG1',
    'KG 2',
    'Primary 1',
    'Pri 2',
    'Pri 3',
    'Pri 4',
    'Pri 5',
    'Pri 6',
    'JSS 1',
    'JSS 2',
    'JSS 3',
    'SSS 1',
    'SSS 2',
    'SSS 3',
  ]);
});
