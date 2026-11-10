/**
 * Fail closed when production-shaped settings are incomplete.
 * Usage: node scripts/validate-production-config.mjs
 * Reads process env. Does not print values.
 */
const required = ['APP_PUBLIC_URL', 'API_PUBLIC_URL', 'TRUSTED_HOST_SUFFIX', 'FILE_SCANNER', 'LOG_LEVEL'];
const missing = required.filter((name) => !String(process.env[name] ?? '').trim());
if (missing.length) {
  console.error(`production-config FAIL — missing ${missing.join(', ')}`);
  process.exit(1);
}
const web = process.env.APP_PUBLIC_URL ?? '';
const api = process.env.API_PUBLIC_URL ?? '';
const suffix = process.env.TRUSTED_HOST_SUFFIX ?? '';
const scanner = process.env.FILE_SCANNER ?? '';
const level = (process.env.LOG_LEVEL ?? '').toLowerCase();
if (!web.startsWith('https://') || !api.startsWith('https://')) {
  console.error('production-config FAIL — public URLs must be https');
  process.exit(1);
}
if (suffix === '.localhost' || suffix === 'localhost') {
  console.error('production-config FAIL — localhost suffix is not a production host');
  process.exit(1);
}
if (scanner !== 'orchestrated' && scanner !== 'clamav') {
  console.error('production-config FAIL — scanner must be orchestrated or clamav');
  process.exit(1);
}
if (level === 'debug' || level === 'trace') {
  console.error('production-config FAIL — debug logging is rejected');
  process.exit(1);
}
console.log('production-config PASS — required production settings are present and not printed');
