import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CbtAnswersSaveSchema, CbtExamCreateSchema } from './cbt.js';

const uuid = '11111111-1111-4111-8111-111111111111';

test('CBT create and answer payloads are strict', () => {
  CbtExamCreateSchema.parse({
    examPaperId: uuid,
    startsAt: '2026-11-07T09:00:00.000Z',
    endsAt: '2026-11-07T11:00:00.000Z',
    durationMinutes: 30,
  });
  assert.throws(() =>
    CbtExamCreateSchema.parse({ examPaperId: uuid, startsAt: 'now', endsAt: 'later', extra: true }),
  );
  CbtAnswersSaveSchema.parse({ answers: [{ questionId: uuid, selectedOption: 'B' }] });
  assert.throws(() =>
    CbtAnswersSaveSchema.parse({ answers: [{ questionId: uuid, selectedOption: 'E' }] }),
  );
});
