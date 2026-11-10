#!/usr/bin/env node
/** Download pinned gitleaks binary into tools/gitleaks/ */
import { mkdirSync, writeFileSync, existsSync, createWriteStream } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { Readable } from 'node:stream';

const PINNED = '8.24.3';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'tools', 'gitleaks');
mkdirSync(outDir, { recursive: true });

const platform = process.platform;
const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
let asset;
if (platform === 'win32')
  asset = `gitleaks_${PINNED}_windows_${arch === 'x64' ? 'x64' : 'arm64'}.zip`;
else if (platform === 'darwin') asset = `gitleaks_${PINNED}_darwin_${arch}.tar.gz`;
else asset = `gitleaks_${PINNED}_linux_${arch}.tar.gz`;

const url = `https://github.com/gitleaks/gitleaks/releases/download/v${PINNED}/${asset}`;
console.log('Downloading', url);
const res = await fetch(url);
if (!res.ok) {
  console.error('Download failed', res.status);
  process.exit(1);
}
const buf = Buffer.from(await res.arrayBuffer());
const zipPath = join(outDir, asset);
writeFileSync(zipPath, buf);
const sha = createHash('sha256').update(buf).digest('hex');

if (asset.endsWith('.zip')) {
  if (platform === 'win32') {
    const ps = spawnSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${outDir}' -Force`,
      ],
      { stdio: 'inherit' },
    );
    if (ps.status !== 0) process.exit(ps.status ?? 1);
  }
} else {
  const tar = spawnSync('tar', ['-xzf', zipPath, '-C', outDir], { stdio: 'inherit' });
  if (tar.status !== 0) process.exit(tar.status ?? 1);
}

writeFileSync(
  join(outDir, 'VERSION.txt'),
  `version=${PINNED}\nsource=${url}\nsha256_archive=${sha}\n`,
  'utf8',
);
console.log('Installed gitleaks', PINNED, 'sha256', sha);
