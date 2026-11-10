import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildAttachmentDisposition } from './content-disposition.js';

test('Content-Disposition strips CR/LF and quote injection', () => {
  const header = buildAttachmentDisposition('report\r\nX-Injected: yes.pdf');
  assert.doesNotMatch(header, /\r|\n/);
  // Header injection is blocked by removing controls; remaining text is a single filename token.
  assert.equal(header.includes('\r'), false);
  assert.equal(header.includes('\n'), false);
  assert.match(header, /^attachment;/);
  assert.match(header, /filename="/);
  assert.equal(header.split('\n').length, 1);
});

test('Content-Disposition escapes quotes and semicolons from filenames', () => {
  const header = buildAttachmentDisposition('a"b;c.pdf');
  assert.doesNotMatch(header, /a"b/);
  assert.match(header, /filename\*=UTF-8''/);
});
