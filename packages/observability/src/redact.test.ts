import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { test } from 'node:test';
import { createLogger, resolveLogLevel } from './index.js';

test('production debug is overridden to info', () => {
  assert.equal(resolveLogLevel('debug', 'production'), 'info');
  assert.equal(resolveLogLevel('trace', 'production'), 'info');
  assert.equal(resolveLogLevel('warn', 'production'), 'warn');
  assert.equal(resolveLogLevel('debug', 'development'), 'debug');
});

test('logger redacts password, token, and session fields', async () => {
  const lines: string[] = [];
  const dest = new Writable({
    write(chunk, _enc, callback) {
      lines.push(String(chunk));
      callback();
    },
  });
  const log = createLogger('test', 'info', dest);
  const secret = 'super-secret-value';
  const session = 'session-value-should-not-appear';
  log.info({ password: secret, token: secret, sessionToken: session, note: 'ok' }, 'event');
  await new Promise((resolve) => setImmediate(resolve));
  const text = lines.join('');
  assert.equal(text.includes(secret), false);
  assert.equal(text.includes(session), false);
  assert.match(text, /REDACTED/);
  assert.match(text, /"note":"ok"/);
});
