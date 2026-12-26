import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'app', '(product)', 'platform', '(console)');

function walk(d, a = []) {
  for (const n of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, n.name);
    if (n.isDirectory()) walk(p, a);
    else if (n.name.endsWith('.tsx')) a.push(p);
  }
  return a;
}

const bare = [];
for (const f of walk(root)) {
  const s = fs.readFileSync(f, 'utf8');
  if (!s.includes('ms-plat-table')) continue;
  const tables = (s.match(/<table className="ms-plat-table/g) || []).length;
  const regions = (s.match(/<PlatformTableRegion/g) || []).length;
  if (tables > regions) bare.push({ f: path.relative(root, f), tables, regions });
}
console.log(JSON.stringify(bare, null, 2));