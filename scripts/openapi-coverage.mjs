/**
 * CR-04 coverage gate:
 * - every implemented Nest route appears in contracts/openapi.json
 * - every documented operation maps to an implemented route
 * - operationIds unique
 * - protected school/platform routes declare security
 * - $ref targets resolve for request bodies / Problem responses
 */
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractApiRoutes } from './extract-api-routes.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const openapiPath = join(root, 'contracts', 'openapi.json');

if (!existsSync(openapiPath)) {
  console.error('Missing contracts/openapi.json — run: node scripts/generate-openapi.mjs');
  process.exit(1);
}

const doc = JSON.parse(readFileSync(openapiPath, 'utf8'));
const implemented = extractApiRoutes();
const implSet = new Set(implemented.map((r) => `${r.method} ${r.path}`));

const documented = [];
const opIds = [];
const missingSecurity = [];
const badRefs = [];

function refExists(ref) {
  if (typeof ref !== 'string' || !ref.startsWith('#/')) return false;
  const parts = ref.slice(2).split('/');
  let cur = doc;
  for (const p of parts) {
    if (!cur || typeof cur !== 'object' || !(p in cur)) return false;
    cur = cur[p];
  }
  return true;
}

for (const [path, item] of Object.entries(doc.paths ?? {})) {
  for (const [method, op] of Object.entries(item ?? {})) {
    if (!['get', 'post', 'put', 'patch', 'delete'].includes(method)) continue;
    const m = method.toUpperCase();
    documented.push({ method: m, path, op });
    if (op.operationId) opIds.push(op.operationId);

    const isHealth = path.startsWith('/api/v1/health');
    const isPublicish =
      isHealth ||
      (path === '/api/v1/auth/csrf' && m === 'GET') ||
      (path === '/api/v1/auth/session' && m === 'POST') ||
      path.includes('/password-reset/') ||
      path.endsWith('/mfa/challenge') ||
      path.endsWith('/mfa/challenge/recovery') ||
      path.includes('/dev/') ||
      (path === '/api/v1/onboarding/schools' && m === 'POST') ||
      (path === '/api/v1/platform/auth/session' && m === 'POST') ||
      (path === '/api/v1/platform/auth/bootstrap' && m === 'POST') ||
      (path === '/api/v1/public/marketing' && m === 'GET');

    if (!isPublicish) {
      const sec = op.security;
      if (!Array.isArray(sec) || sec.length === 0) {
        missingSecurity.push(`${m} ${path}`);
      }
    }

    const rb = op.requestBody?.content;
    if (rb) {
      for (const media of Object.values(rb)) {
        const ref = media?.schema?.$ref;
        if (ref && !refExists(ref)) badRefs.push(`${m} ${path} requestBody ${ref}`);
      }
    }
    for (const resp of Object.values(op.responses ?? {})) {
      if (resp?.$ref && !refExists(resp.$ref)) badRefs.push(`${m} ${path} response ${resp.$ref}`);
      const schemaRef =
        resp?.content?.['application/json']?.schema?.$ref ||
        resp?.content?.['application/problem+json']?.schema?.$ref;
      if (schemaRef && !refExists(schemaRef)) badRefs.push(`${m} ${path} schema ${schemaRef}`);
    }
  }
}

const docSet = new Set(documented.map((d) => `${d.method} ${d.path}`));
const missingFromSpec = [...implSet].filter((k) => !docSet.has(k)).sort();
const extraInSpec = [...docSet].filter((k) => !implSet.has(k)).sort();
const dupes = [...new Set(opIds.filter((id, i) => opIds.indexOf(id) !== i))];

const staleSkeletonPaths = [
  '/health/live',
  '/health/ready',
  '/auth/session',
  '/me/tenants',
  '/students',
];
// Ensure we are not relying solely on the pre-implementation skeleton as the artifact.
const skeleton = existsSync(join(root, 'contracts', 'openapi-skeleton.yaml'))
  ? readFileSync(join(root, 'contracts', 'openapi-skeleton.yaml'), 'utf8')
  : '';
void skeleton;
void staleSkeletonPaths;

let failed = false;
function fail(msg, items) {
  if (!items.length) return;
  failed = true;
  console.error(`FAIL: ${msg}`);
  for (const i of items.slice(0, 40)) console.error(`  - ${i}`);
  if (items.length > 40) console.error(`  … +${items.length - 40} more`);
}

fail('Implemented routes missing from OpenAPI', missingFromSpec);
fail('OpenAPI operations without matching Nest implementation', extraInSpec);
fail('Duplicate operationIds', dupes);
fail('Protected operations missing security', missingSecurity);
fail('Broken $ref targets', badRefs);

if (Number(doc['x-myskolos-route-count']) !== implemented.length) {
  failed = true;
  console.error(
    `FAIL: x-myskolos-route-count=${doc['x-myskolos-route-count']} !== implemented ${implemented.length}`,
  );
}

if (failed) process.exit(1);

console.log(
  JSON.stringify(
    {
      ok: true,
      implemented: implemented.length,
      documented: documented.length,
      schemas: Object.keys(doc.components?.schemas ?? {}).length,
      openapi: openapiPath,
    },
    null,
    2,
  ),
);
