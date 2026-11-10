import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BehaviourDecideSchema, BehaviourFollowupCreateSchema } from './behaviour.js';

test('behaviour decision and follow-up payloads are strict', () => {
  BehaviourDecideSchema.parse({ outcome: 'Restorative conversation with form teacher' });
  assert.throws(() => BehaviourDecideSchema.parse({ outcome: 'ok', extra: true }));
  BehaviourFollowupCreateSchema.parse({ body: 'Check-in next week', dueOn: '2026-11-14' });
  assert.throws(() => BehaviourFollowupCreateSchema.parse({ body: 'x' }));
});
