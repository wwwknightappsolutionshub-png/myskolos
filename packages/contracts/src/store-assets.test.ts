import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StoreAssetAllocateSchema, StoreAssetDisposeSchema } from './store.js';

const uuid = '11111111-1111-4111-8111-111111111111';

test('asset allocate and dispose payloads are strict', () => {
  StoreAssetAllocateSchema.parse({ custodianType: 'staff', staffAccountId: uuid, location: 'ICT' });
  assert.throws(() => StoreAssetAllocateSchema.parse({ custodianType: 'staff', extra: true }));
  StoreAssetDisposeSchema.parse({ reason: 'Beyond repair', disposedOn: '2026-11-07' });
  assert.throws(() =>
    StoreAssetDisposeSchema.parse({ reason: 'Beyond repair', disposedOn: '07/11/2026' }),
  );
});
