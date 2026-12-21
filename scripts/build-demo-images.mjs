#!/usr/bin/env node
/**
 * Build the unified demo/production app image referenced by infra/deploy/production.compose.yml
 * Usage: node scripts/build-demo-images.mjs [tag]
 * Default tag: myskolos/demo-app:local
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tag = process.argv[2] || 'myskolos/demo-app:local';

const result = spawnSync(
  'docker',
  ['build', '-f', 'infra/docker/Dockerfile', '-t', tag, '.'],
  { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' },
);

if (result.status !== 0) {
  console.error(`docker build failed (exit ${result.status ?? 1})`);
  process.exit(result.status ?? 1);
}
console.log(`Built ${tag}`);