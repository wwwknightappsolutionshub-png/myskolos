import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

test('local Compose and the quality workflow pin PostgreSQL 17', () => {
  const compose = readFileSync(join(root, 'infra', 'compose', 'dev.compose.yml'), 'utf8');
  const workflow = readFileSync(join(root, '.github', 'workflows', 'quality.yml'), 'utf8');
  assert.match(compose, /image: postgres:17-alpine/);
  assert.match(workflow, /image: postgres:17-alpine/);
  assert.doesNotMatch(compose, /postgres:18/);
  assert.doesNotMatch(workflow, /postgres:18/);
});
