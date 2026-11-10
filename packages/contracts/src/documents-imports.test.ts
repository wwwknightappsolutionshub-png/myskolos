import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DocumentUploadMetaSchema } from './documents.js';
import { ImportCommitSchema } from './imports.js';

test('document upload meta requires title and allowlisted category', () => {
  const ok = DocumentUploadMetaSchema.parse({ title: 'Policy', category: 'general' });
  assert.equal(ok.ownerType, 'school');
  assert.throws(() => DocumentUploadMetaSchema.parse({ title: 'x', category: 'secret' }));
  const appDoc = DocumentUploadMetaSchema.parse({
    title: 'Birth cert',
    category: 'admission',
    ownerType: 'application',
    ownerId: '00000000-0000-4000-8000-000000000001',
  });
  assert.equal(appDoc.ownerType, 'application');
});

test('import commit requires an idempotency key', () => {
  ImportCommitSchema.parse({ idempotencyKey: 'commit-key-abc' });
  assert.throws(() => ImportCommitSchema.parse({ idempotencyKey: 'short' }));
});
