/**
 * Payload bin/loadEnv expects a CJS default export on @next/env; tsx can leave it undefined.
 */
const nextEnv = require('@next/env');
const p = require.resolve('@next/env');
require.cache[p] = {
  id: p,
  filename: p,
  loaded: true,
  exports: { ...nextEnv, default: nextEnv },
  children: [],
  paths: [],
};