#!/usr/bin/env node
/**
 * HTTP E2E gate — real NestJS + PostgreSQL tenant/auth tests.
 * Runs one file per process so DROP DATABASE FORCE cannot collide with another file's
 * in-process TestEnv (shared control-plane teardown).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const apiDir = join(root, 'apps', 'api');
if (!existsSync(join(apiDir, 'package.json'))) {
  console.error('test:e2e BLOCKED — apps/api missing');
  process.exit(1);
}

const files = readdirSync(join(apiDir, 'src', 'e2e'))
  .filter((f) => f.endsWith('.e2e.test.ts'))
  .sort();
if (files.length === 0) {
  console.error('test:e2e BLOCKED — no e2e files');
  process.exit(1);
}

const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
const failed = [];
let passed = 0;

for (const file of files) {
  console.log(`\n=== HTTP e2e ${file} ===`);
  const result = spawnSync(
    pnpm,
    ['exec', 'node', '--import', 'tsx', '--test', '--test-concurrency=1', `src/e2e/${file}`],
    { cwd: apiDir, stdio: 'inherit', shell: true, env: process.env },
  );
  if ((result.status ?? 1) === 0) passed += 1;
  else failed.push(file);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500);
}

console.log(
  JSON.stringify(
    {
      files: files.length,
      passed,
      failed: failed.length,
      failedFiles: failed,
      note: 'One Nest HTTP e2e file per process; not a product-scope change',
    },
    null,
    2,
  ),
);
process.exit(failed.length ? 1 : 0);
