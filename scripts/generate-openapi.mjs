/**
 * Generate contracts/openapi.json from Nest controller inventory + @myskolos/contracts builders.
 */
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractApiRoutes } from './extract-api-routes.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'contracts');
const contractsPkg = join(root, 'packages', 'contracts');
mkdirSync(outDir, { recursive: true });

const routes = extractApiRoutes();
const routesFile = join(outDir, '.routes-inventory.json');
const outFile = join(outDir, 'openapi.json');
writeFileSync(routesFile, `${JSON.stringify(routes, null, 2)}\n`, 'utf8');

const tsxCli = join(contractsPkg, 'node_modules', 'tsx', 'dist', 'cli.mjs');
if (!existsSync(tsxCli)) {
  console.error(`tsx CLI not found at ${tsxCli}`);
  process.exit(1);
}

const r = spawnSync(
  process.execPath,
  [
    tsxCli,
    'scripts/generate-openapi.ts',
    '../../contracts/.routes-inventory.json',
    '../../contracts/openapi.json',
  ],
  { cwd: contractsPkg, encoding: 'utf8', shell: false },
);
process.stdout.write(r.stdout || '');
process.stderr.write(r.stderr || '');
if (r.status !== 0) process.exit(r.status ?? 1);

JSON.parse(readFileSync(outFile, 'utf8'));
