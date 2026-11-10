/**
 * Static inventory of Nest controller routes under apps/api/src.
 * Associates each HTTP decorator with the nearest preceding @Controller.
 * Does not invent endpoints.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'apps', 'api', 'src');

function stripQuotes(s) {
  const t = String(s ?? '').trim();
  if (
    (t.startsWith("'") && t.endsWith("'")) ||
    (t.startsWith('"') && t.endsWith('"')) ||
    (t.startsWith('`') && t.endsWith('`'))
  ) {
    return t.slice(1, -1);
  }
  return t;
}

export function extractApiRoutes(apiSrcDir = dir) {
  const files = readdirSync(apiSrcDir).filter((f) => f.endsWith('.controller.ts'));
  const routes = [];

  for (const f of files) {
    const src = readFileSync(join(apiSrcDir, f), 'utf8');
    const events = [];
    for (const m of src.matchAll(/@Controller\(([^)]*)\)/g)) {
      events.push({ index: m.index ?? 0, kind: 'controller', base: stripQuotes(m[1] || '') });
    }
    for (const m of src.matchAll(/@(Get|Post|Put|Patch|Delete)\(([^)]*)\)/g)) {
      events.push({
        index: m.index ?? 0,
        kind: 'method',
        method: m[1].toUpperCase(),
        sub: stripQuotes(m[2] || ''),
      });
    }
    events.sort((a, b) => a.index - b.index);

    let base = '';
    for (const ev of events) {
      if (ev.kind === 'controller') {
        base = ev.base;
        continue;
      }
      const parts = ['api/v1', base, ev.sub].filter(
        (p) => p !== undefined && p !== null && p !== '',
      );
      let path = '/' + parts.join('/');
      path = path.replace(/\/+/g, '/');
      path = path.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
      routes.push({ file: f, method: ev.method, path });
    }
  }

  routes.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
  const unique = new Map();
  for (const r of routes) unique.set(`${r.method} ${r.path}`, r);
  return [...unique.values()];
}

if (
  import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` ||
  process.argv[1]?.endsWith('extract-api-routes.mjs')
) {
  const list = extractApiRoutes();
  if (process.argv.includes('--json')) {
    process.stdout.write(JSON.stringify(list, null, 2) + '\n');
  } else {
    for (const r of list) process.stdout.write(`${r.method.padEnd(6)} ${r.path}\n`);
    process.stdout.write(`COUNT=${list.length}\n`);
  }
}
