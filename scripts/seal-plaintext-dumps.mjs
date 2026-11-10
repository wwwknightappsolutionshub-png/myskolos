/**
 * Replace leftover plaintext SQL dumps with encrypted artifacts.
 * Deletes a .sql file only after the ciphertext decrypts to the same bytes.
 * Does not print file contents or the encryption key.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decryptBackupBytes, encryptBackupBytes } from './backup-envelope.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function loadDotEnv() {
  const file = join(root, '.env');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const i = trimmed.indexOf('=');
    if (i < 0) continue;
    const key = trimmed.slice(0, i);
    if (!(key in process.env)) process.env[key] = trimmed.slice(i + 1);
  }
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.sql')) out.push(full);
  }
  return out;
}

loadDotEnv();
const key = process.env.APP_ENCRYPTION_KEY?.trim() ?? '';
if (key.length < 16) {
  console.error('FAIL: APP_ENCRYPTION_KEY is not configured');
  process.exit(1);
}
const rootDir = join(root, '.data', 'local-backups');
if (!existsSync(rootDir)) {
  console.log(JSON.stringify({ sealed: 0 }));
  process.exit(0);
}
let sealed = 0;
for (const file of walk(rootDir)) {
  const plain = readFileSync(file);
  const before = createHash('sha256').update(plain).digest('hex');
  const encrypted = encryptBackupBytes(plain, key);
  const after = createHash('sha256').update(decryptBackupBytes(encrypted, key)).digest('hex');
  if (before !== after || encrypted.subarray(0, 4).toString() !== 'MSBK') {
    console.error('FAIL: ciphertext did not verify; plaintext was left in place');
    process.exit(1);
  }
  writeFileSync(`${file}.msbk`, encrypted);
  rmSync(file);
  sealed += 1;
}
console.log(JSON.stringify({ sealed, plaintextSqlRemaining: walk(rootDir).length }));
