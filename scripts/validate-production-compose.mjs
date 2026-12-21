/**
 * Fail closed when the production Compose template is incomplete.
 * Usage: node scripts/validate-production-compose.mjs [path]
 * Does not start containers and does not print secret values.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const file = process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), '..', 'infra', 'deploy', 'production.compose.yml');
const text = readFileSync(file, 'utf8');
const required = [
  'postgres:17-alpine',
  'internal: true',
  'pgdata:/var/lib/postgresql/data',
  'CONTROL_DATABASE_URL:?',
  'APP_ENCRYPTION_KEY:?',
  'CSRF_SECRET:?',
  'POSTGRES_PASSWORD:?',
  'APP_IMAGE:?',
  'FILE_SCANNER:?',
  'WEB_ORIGIN_ALLOWLIST:?',
  'clamav/clamav',
  'Caddyfile',
  'SITE_DOMAIN:?',
  'healthcheck:',
  'logging:',
  'condition: service_healthy',
  'LOG_LEVEL:',
];
const missing = required.filter((token) => !text.includes(token));
const secretLiteral = /(?:PASSWORD|SECRET|KEY)\s*:\s*["']?[A-Za-z0-9/+]{8,}/.test(text) && !text.includes(':?');
const requirePassArg = /--requirepass/.test(text);
const hardcodedUrl = /postgres(?:ql)?:\/\/[^$\s]+/.test(text);
if (missing.length || secretLiteral || hardcodedUrl || requirePassArg) {
  console.error(`production-compose FAIL — missing ${missing.join(', ') || 'none'}; secret literal ${secretLiteral}; hardcoded url ${hardcodedUrl}; requirepass argument ${requirePassArg}`);
  process.exit(1);
}
const services = ['proxy', 'web', 'api', 'worker', 'postgres'];
const absent = services.filter((name) => !text.includes(`\n  ${name}:`));
if (absent.length) {
  console.error(`production-compose FAIL — missing services ${absent.join(', ')}`);
  process.exit(1);
}
console.log('production-compose PASS — template names its required runtime values and contains no secret literals');
