import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planModuleDecision } from '../public-content.js';

test('a school with no plan is not denied a module', () => {
  assert.equal(planModuleDecision({ assigned: false, moduleCodes: ['fees'], code: 'hostels' }), 'allow');
});

test('a plan with no module rows keeps existing access', () => {
  assert.equal(planModuleDecision({ assigned: true, moduleCodes: null, code: 'hostels' }), 'allow');
});

test('a plan denies a module that was not selected', () => {
  assert.equal(planModuleDecision({ assigned: true, moduleCodes: ['fees'], code: 'hostels' }), 'deny');
  assert.equal(planModuleDecision({ assigned: true, moduleCodes: ['fees', 'hostels'], code: 'hostels' }), 'allow');
});
