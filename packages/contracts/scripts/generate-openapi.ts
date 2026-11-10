import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { buildOpenApiDocument, listOpenApiOperations } from '../src/openapi-document.js';

const routesFile = process.argv[2];
const outFile = process.argv[3];
if (!routesFile || !outFile) {
  console.error('Usage: tsx scripts/generate-openapi.ts <routes.json> <openapi.json>');
  process.exit(1);
}

const routes = JSON.parse(readFileSync(routesFile, 'utf8')) as Array<{
  method: string;
  path: string;
}>;
const doc = buildOpenApiDocument(routes);
const ops = listOpenApiOperations(doc);
const opIds = ops.map((o) => o.operationId);
const dupes = [...new Set(opIds.filter((id, i) => opIds.indexOf(id) !== i))];
if (dupes.length) {
  console.error(`Duplicate operationIds: ${dupes.join(', ')}`);
  process.exit(1);
}

mkdirSync(dirname(resolve(outFile)), { recursive: true });
writeFileSync(outFile, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
console.log(
  JSON.stringify(
    {
      ok: true,
      outFile,
      routeCount: routes.length,
      operationCount: ops.length,
      schemaCount: Object.keys(
        (doc as { components: { schemas: Record<string, unknown> } }).components.schemas,
      ).length,
    },
    null,
    2,
  ),
);
