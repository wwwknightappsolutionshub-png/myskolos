/**
 * Classify gitleaks matches in local SQL dumps without printing matched values.
 * Usage: node scripts/scan-dump-findings.mjs
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const bin = join(root, 'tools', 'gitleaks', process.platform === 'win32' ? 'gitleaks.exe' : 'gitleaks');
const source = join(root, '.data', 'local-backups');

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.sql')) out.push(full);
  }
  return out;
}

function columnAt(lines, lineNumber, column) {
  let header = '';
  for (let i = lineNumber - 2; i >= 0; i -= 1) {
    const line = lines[i] ?? '';
    if (line.startsWith('COPY ') || line.startsWith('INSERT INTO ')) {
      header = line;
      break;
    }
  }
  const names = header.match(/\(([^)]*)\)/);
  const columns = names ? names[1].split(',').map((part) => part.trim().replace(/"/g, '')) : [];
  const row = lines[lineNumber - 1] ?? '';
  let index = 0;
  let cursor = 0;
  while (cursor < column - 1 && cursor < row.length) {
    if (row[cursor] === '\t') index += 1;
    cursor += 1;
  }
  const fields = row.split('\t');
  const value = fields[index] ?? '';
  return {
    statement: header.startsWith('COPY ') ? 'COPY' : header.startsWith('INSERT INTO ') ? 'INSERT' : 'unknown',
    table: (header.match(/(?:COPY|INSERT INTO)\s+([^\s(]+)/) || [])[1] || 'unknown',
    column: columns[index] || 'unknown',
    length: value.length,
    digits: /\d/.test(value),
    hexOnly: /^[0-9a-f]+$/i.test(value),
    sealed: value.startsWith('v1$'),
  };
}

function classify(info) {
  const column = info.column.toLowerCase();
  if (info.sealed || column.includes('sealed') || column.includes('secret') || column.includes('password') || column.includes('token') || column.includes('hash')) {
    return 'application-secret-in-dump';
  }
  if (info.length < 20 || info.hexOnly) return 'likely-false-positive';
  if (info.statement === 'unknown') return 'unclassified';
  return 'application-data';
}

const sqlFiles = walk(source);
if (!existsSync(bin)) {
  console.error('scan-dump-findings BLOCKED — gitleaks binary is missing');
  process.exit(1);
}
const reportDir = mkdtempSync(join(tmpdir(), 'myskolos-scan-'));
const reportPath = join(reportDir, 'report.json');
const scan = spawnSync(
  bin,
  ['detect', '--no-git', '--source', source, '--report-format', 'json', '--report-path', reportPath, '--redact', '--exit-code', '1'],
  { encoding: 'utf8' },
);
let findings = [];
if (existsSync(reportPath) && statSync(reportPath).size > 0) {
  findings = JSON.parse(readFileSync(reportPath, 'utf8'));
}
rmSync(reportDir, { recursive: true, force: true });
const rows = [];
for (const finding of findings) {
  const file = finding.File || finding.file || '';
  const line = Number(finding.StartLine || finding.startLine || 0);
  const column = Number(finding.StartColumn || finding.startColumn || 1);
  const lines = readFileSync(file, 'utf8').split(/\n/);
  const info = columnAt(lines, line, column);
  rows.push({
    file: relative(root, file).replace(/\\/g, '/'),
    line,
    rule: finding.RuleID || finding.ruleID || finding.Description || 'unknown',
    ...info,
    classification: classify(info),
  });
}
const unclassified = rows.filter((row) => row.classification === 'unclassified');
console.log(JSON.stringify({
  sqlFiles: sqlFiles.length,
  findings: rows.length,
  scannerExit: scan.status,
  rows,
  unclassified: unclassified.length,
}, null, 2));
process.exit(unclassified.length ? 2 : 0);
