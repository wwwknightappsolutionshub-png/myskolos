import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

test('design tokens keep owner-approved palette', () => {
  const css = readFileSync(resolve(process.cwd(), '../../packages/ui/src/styles.css'), 'utf8');
  assert.match(css, /--ms-navy:\s*#00203f/i);
  assert.match(css, /--ms-blue:\s*#004e89/i);
  assert.match(css, /--ms-cyan:\s*#007ea7/i);
  assert.match(css, /Anek/);
  assert.match(css, /--ms-font-display:\s*var\(--font-display\)/);
});
