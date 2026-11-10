import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AnnouncementCreateSchema, AnnouncementPatchSchema } from './announcements.js';

const uuid = '11111111-1111-4111-8111-111111111111';

test('announcement create requires title, body and a known audience', () => {
  const ok = AnnouncementCreateSchema.parse({
    title: 'Term start',
    body: 'School resumes on Monday.',
    audienceType: 'school',
  });
  assert.equal(ok.audienceType, 'school');
  assert.throws(() =>
    AnnouncementCreateSchema.parse({
      title: 'x',
      body: 'y',
      audienceType: 'everyone',
    }),
  );
});

test('announcement patch cannot include a status field', () => {
  AnnouncementPatchSchema.parse({ title: 'Updated' });
  assert.throws(() => AnnouncementPatchSchema.parse({ status: 'published' }));
  AnnouncementCreateSchema.parse({
    title: 'Class note',
    body: 'Bring sports kit.',
    audienceType: 'class',
    classGroupId: uuid,
  });
});
