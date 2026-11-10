import pino, { type Logger } from 'pino';

const REDACT_PATHS = [
  'password',
  'passwordHash',
  'token',
  'sessionToken',
  'authorization',
  'cookie',
  'csrfSecret',
  'encryptionKey',
  'connectionString',
  'databaseUrl',
  'secret',
  'apiKey',
  '*.password',
  '*.token',
  '*.secret',
  'req.headers.authorization',
  'req.headers.cookie',
];

/** Production must not stay on debug/trace even if a caller bypasses env validation. */
export function resolveLogLevel(level: string | undefined, nodeEnv = process.env.NODE_ENV): string {
  const requested = (level ?? 'info').toLowerCase();
  if (nodeEnv === 'production' && (requested === 'debug' || requested === 'trace')) return 'info';
  return requested || 'info';
}

export function createLogger(
  name: string,
  level = process.env.LOG_LEVEL ?? 'info',
  destination?: NodeJS.WritableStream,
): Logger {
  const resolved = resolveLogLevel(level);
  const options = {
    name,
    level: resolved,
    redact: {
      paths: REDACT_PATHS,
      censor: '[REDACTED]',
    },
  };
  return destination ? pino(options, destination) : pino(options);
}

export type { Logger };
