import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const consoleRoot = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'app',
  '(product)',
  'platform',
  '(console)',
);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, name.name);
    if (name.isDirectory()) walk(p, out);
    else if (name.name.endsWith('.tsx')) out.push(p);
  }
  return out;
}

test('platform console: every ms-plat-table is wrapped in PlatformTableRegion', () => {
  const gaps: string[] = [];
  for (const file of walk(consoleRoot)) {
    const s = fs.readFileSync(file, 'utf8');
    if (!s.includes('ms-plat-table')) continue;
    const tables = (s.match(/<table className="ms-plat-table/g) || []).length;
    const regions = (s.match(/<PlatformTableRegion/g) || []).length;
    if (tables > regions) {
      gaps.push(`${path.relative(consoleRoot, file)} (${tables} tables, ${regions} regions)`);
    }
  }
  assert.equal(gaps.length, 0, gaps.join('\n'));
});

test('platform console: no legacy ms-an-card sections', () => {
  const hits: string[] = [];
  for (const file of walk(consoleRoot)) {
    const s = fs.readFileSync(file, 'utf8');
    if (s.includes('ms-an-card')) hits.push(path.relative(consoleRoot, file));
  }
  assert.equal(hits.length, 0, hits.join('\n'));
});