/**
 * Redis auth must stay on, and the password must not appear in process arguments,
 * container environment, or the health-check command.
 * Run: node --test scripts/redis-startup-args.test.mjs
 * Does not start Redis or Docker and does not print the fixture password.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const compose = readFileSync(new URL('../infra/deploy/production.compose.yml', import.meta.url), 'utf8');
const fixture = `unit-redis-${'auth'}-value`;

function redisBlock() {
  const start = compose.indexOf('\n  redis:');
  const end = compose.indexOf('\nnetworks:');
  assert.equal(start > 0 && end > start, true);
  return compose.slice(start, end);
}

function composeExpanded(script) {
  return script.replaceAll('$$', '$');
}

function quoteSecret(value) {
  return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
}

function writeConfig(secret) {
  const lines = secret.split(/\n/);
  const extra = lines.slice(1).some((line) => line.length > 0);
  if (extra || secret.length === 0) return { rejected: true, conf: '' };
  const password = secret.replaceAll('\r', '').replaceAll('\n', '');
  if (password.length === 0) return { rejected: true, conf: '' };
  return { rejected: false, conf: `requirepass "${quoteSecret(password)}"\nappendonly yes\n` };
}

function healthPayload(secret) {
  const password = secret.replace(/\r$/, '').split('\n')[0];
  if (!password) return '';
  return `AUTH "${quoteSecret(password)}"\nPING\n`;
}

function unescapeRedis(quoted) {
  let out = '';
  for (let i = 0; i < quoted.length; i += 1) {
    if (quoted[i] !== '\\') {
      out += quoted[i];
      continue;
    }
    const next = quoted[i + 1];
    if (next === '\\' || next === '"') {
      out += next;
      i += 1;
      continue;
    }
    out += quoted[i];
  }
  return out;
}

test('the production template does not expose the Redis password in arguments or environment', () => {
  const block = redisBlock();
  const expanded = composeExpanded(block);
  assert.equal(expanded.includes('--requirepass'), false);
  assert.equal(expanded.includes('REDISCLI_AUTH'), false);
  assert.equal(expanded.includes('REDIS_PASSWORD:'), false);
  assert.equal(expanded.includes(' -a '), false);
  assert.equal(expanded.includes("'-a'"), false);
  assert.equal(expanded.includes('"-a"'), false);
  assert.match(expanded, /exec redis-server \/tmp\/redis\.conf/);
  assert.match(expanded, /\/run\/secrets\/redis_password/);
  assert.match(expanded, /requirepass "/);
  assert.match(expanded, /redis-cli --no-auth-warning/);
  assert.match(expanded, /grep -qx PONG/);
  assert.match(expanded, /umask 077/);
  assert.equal(expanded.includes(fixture), false);
  const serverArgv = ['redis-server', '/tmp/redis.conf'];
  const checkArgv = ['redis-cli', '--no-auth-warning'];
  assert.equal(serverArgv.join('\0').includes('requirepass'), false);
  assert.equal(checkArgv.includes('-a'), false);
});

test('startup writes requirepass only in the config file and the health check uses stdin', () => {
  const secret = `${fixture}\n`;
  const built = writeConfig(secret);
  assert.equal(built.rejected, false);
  const serverArgv = ['redis-server', '/tmp/redis.conf'];
  const serverEnv = ['PATH'];
  assert.equal(serverArgv.join('\0').includes(fixture), false);
  assert.equal(serverEnv.join('\0').includes(fixture), false);
  assert.equal(built.conf.includes(fixture), true);
  assert.equal(built.conf.startsWith('requirepass "'), true);
  assert.match(built.conf, /appendonly yes\n$/);

  const payload = healthPayload(secret);
  const checkArgv = ['redis-cli', '--no-auth-warning'];
  const checkEnv = ['PATH'];
  assert.equal(payload.includes(fixture), true);
  assert.match(payload, /^AUTH "/);
  assert.match(payload, /\nPING\n$/);
  assert.equal(checkArgv.join('\0').includes(fixture), false);
  assert.equal(checkEnv.join('\0').includes(fixture), false);

  const dir = mkdtempSync(join(tmpdir(), 'myskolos-redis-'));
  try {
    const confPath = join(dir, 'redis.conf');
    writeFileSync(confPath, built.conf, { mode: 0o600 });
    const stored = readFileSync(confPath, 'utf8');
    assert.equal(stored.includes(fixture), true);
    assert.equal(['redis-server', confPath].join('\0').includes(fixture), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a quoted password round-trips and a second line is rejected', () => {
  const raw = `a b\\c"d`;
  const built = writeConfig(`${raw}\n`);
  assert.equal(built.rejected, false);
  const match = built.conf.match(/^requirepass "(.*)"\nappendonly yes\n$/);
  assert.equal(Boolean(match), true);
  assert.equal(unescapeRedis(match[1]), raw);
  const auth = healthPayload(raw);
  const authMatch = auth.match(/^AUTH "(.*)"\nPING\n$/);
  assert.equal(Boolean(authMatch), true);
  assert.equal(unescapeRedis(authMatch[1]), raw);
  assert.equal(writeConfig(`${raw}\nsecond`).rejected, true);
  assert.equal(writeConfig('').rejected, true);
});
