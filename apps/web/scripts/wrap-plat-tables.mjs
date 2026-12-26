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

function depthFromConsole(filePath) {
  const rel = path.relative(root, filePath);
  return Math.max(0, rel.split(path.sep).length - 1);
}

function deskImportPath(filePath) {
  return `${'../'.repeat(depthFromConsole(filePath))}platform-desk`;
}

function ensureTableRegionImport(source, filePath) {
  if (!source.includes('<PlatformTableRegion')) return source;
  const desk = deskImportPath(filePath);
  if (source.includes('PlatformTableRegion')) {
    const re = new RegExp(`from ['"]${desk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]`);
    const importRe = new RegExp(
      `import \\{([^}]+)\\} from ['"]${desk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"];`,
    );
    if (importRe.test(source)) {
      return source.replace(importRe, (_m, inner) => {
        const names = inner.split(',').map((s) => s.trim()).filter(Boolean);
        if (!names.includes('PlatformTableRegion')) names.push('PlatformTableRegion');
        return `import { ${[...new Set(names)].join(', ')} } from '${desk}';`;
      });
    }
    if (re.test(source)) return source;
  }
  const line = `import { PlatformTableRegion } from '${desk}';\n`;
  const idx = source.indexOf('\n');
  return idx === -1 ? line + source : source.slice(0, idx + 1) + line + source.slice(idx + 1);
}

function wrapTables(source) {
  return source.replace(
    /(?:<PlatformTableRegion>\s*)?<table className="ms-plat-table">([\s\S]*?)<\/table>\s*(?:<\/PlatformTableRegion>\s*)?/g,
    (_match, inner) =>
      `<PlatformTableRegion>\n        <table className="ms-plat-table">${inner}</table>\n        </PlatformTableRegion>\n`,
  );
}

let changed = 0;
for (const file of walk(root)) {
  const before = fs.readFileSync(file, 'utf8');
  if (!before.includes('ms-plat-table')) continue;
  let after = wrapTables(before);
  after = ensureTableRegionImport(after, file);
  if (after !== before) {
    fs.writeFileSync(file, after, 'utf8');
    changed += 1;
    console.log('wrapped', path.relative(root, file));
  }
}
console.log(`done: ${changed}`);