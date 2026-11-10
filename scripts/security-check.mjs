#!/usr/bin/env node
/**
 * OD-42 secret scan gate — pinned gitleaks, fail closed, redact findings.
 * Never prints secret values.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PINNED = '8.24.3';
const binName = process.platform === 'win32' ? 'gitleaks.exe' : 'gitleaks';
const localBin = join(root, 'tools', 'gitleaks', binName);

function resolveGitleaks() {
  if (existsSync(localBin)) return localBin;
  const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', [binName], {
    encoding: 'utf8',
  });
  if (which.status === 0) {
    const path = which.stdout
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find(Boolean);
    if (path) return path;
  }
  console.error(
    `security:check BLOCKED — gitleaks ${PINNED} not found at tools/gitleaks/${binName}`,
  );
  console.error('Run: node scripts/install-gitleaks.mjs');
  process.exit(1);
}

function run(bin, args, opts = {}) {
  const result = spawnSync(bin, args, { encoding: 'utf8', ...opts });
  return result;
}

const bin = resolveGitleaks();
const ver = run(bin, ['version']);
if (ver.status !== 0) {
  console.error('security:check FAILED — unable to execute gitleaks');
  process.exit(1);
}
const verText = `${ver.stdout || ''}${ver.stderr || ''}`.trim();
if (!verText.includes(PINNED)) {
  console.error(`security:check FAILED — expected gitleaks ${PINNED}, got: ${verText}`);
  process.exit(1);
}
console.log(`gitleaks ${verText}`);

// Positive control: synthetic high-entropy key must be detected (value never printed).
// Construct bait at runtime so the repository never contains a static detectable secret.
const { randomBytes } = await import('node:crypto');
const tmp = mkdtempSync(join(tmpdir(), 'myskolos-gitleaks-'));
const bait = join(tmp, 'bait.env');
const synthetic = `myskolos_test_secret_${randomBytes(32).toString('hex')}`;
writeFileSync(bait, `MYSKOLOS_SCANNER_BAIT_KEY=${synthetic}\n`, 'utf8');
const detectBait = run(bin, ['detect', '--source', tmp, '--no-git', '--redact', '-v']);
rmSync(tmp, { recursive: true, force: true });
if (detectBait.status === 0) {
  console.error('security:check FAILED — synthetic secret was not detected (scanner ineffective)');
  process.exit(1);
}
const baitOut = `${detectBait.stdout || ''}${detectBait.stderr || ''}`;
if (baitOut.includes(synthetic)) {
  console.error('security:check FAILED — scanner output exposed bait secret value');
  process.exit(1);
}
console.log('gitleaks positive-control: synthetic secret detected (redacted)');

// Scan repository
const args = ['detect', '--source', root, '--redact', '--exit-code', '1'];
if (!existsSync(join(root, '.git'))) args.push('--no-git');
const config = join(root, '.gitleaks.toml');
if (existsSync(config)) args.push('--config', config);

const scan = run(bin, args, { cwd: root });
if (scan.stdout) process.stdout.write(scan.stdout.replace(/AKIA[0-9A-Z]{16}/g, '[REDACTED]'));
if (scan.stderr) process.stderr.write(scan.stderr.replace(/AKIA[0-9A-Z]{16}/g, '[REDACTED]'));

if (scan.status !== 0 && scan.status !== 1) {
  console.error(`security:check FAILED — gitleaks exited ${scan.status}`);
  process.exit(scan.status ?? 1);
}
if (scan.status === 1) {
  console.error('security:check FAILED — secrets detected (values redacted)');
  process.exit(1);
}
console.log('security:check PASS — no secrets detected in the default gate scope');
process.exit(0);
