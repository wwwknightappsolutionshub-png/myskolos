import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestEnv, destroyTestEnv } from '../integration/test-harness.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

function loadDotEnv(): void {
  const file = join(root, '.env');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 0) continue;
    const k = t.slice(0, i);
    const v = t.slice(i + 1);
    if (!(k in process.env)) process.env[k] = v;
  }
}

async function main(): Promise<void> {
  loadDotEnv();
  const env = await createTestEnv();
  // createTestEnv already drops %.test.localhost tenants; destroy closes pools.
  await destroyTestEnv(env);
  console.log('browser-e2e cleanup complete');
}

main().catch((err: unknown) => {
  console.error(String(err));
  process.exit(1);
});
