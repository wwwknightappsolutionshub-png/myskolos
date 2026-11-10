import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AccountingPeriodReopenSchema,
  CashbookCreateSchema,
  DeletionRequestCreateSchema,
} from './ledger.js';

test('ACC-01 / PRIV-03 request bodies reject short notes', () => {
  assert.throws(() => AccountingPeriodReopenSchema.parse({ reason: 'short' }));
  AccountingPeriodReopenSchema.parse({ reason: 'Need to post a reversal' });
  assert.throws(() =>
    CashbookCreateSchema.parse({
      academicTermId: 'not-uuid',
      statementRef: 'stmt-1',
      statementClosingKobo: 1,
    }),
  );
  DeletionRequestCreateSchema.parse({
    requestKind: 'own_login',
    subjectNote: 'Please review my login at this school',
  });
  assert.throws(() =>
    DeletionRequestCreateSchema.parse({ requestKind: 'own_login', subjectNote: 'short' }),
  );
});
