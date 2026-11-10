/**
 * Thin wrapper — prefer:
 *   pnpm --filter @myskolos/db run rehearsal:migrate -- [--dry-run] [--failure-threshold N]
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const r = spawnSync(
  process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
  ['--filter', '@myskolos/db', 'run', 'rehearsal:migrate', '--', ...process.argv.slice(2)],
  { cwd: root, stdio: 'inherit', shell: false },
);
process.exit(r.status ?? 1);
