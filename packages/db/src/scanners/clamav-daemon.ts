import { createConnection, type Socket } from 'node:net';
import { access, stat } from 'node:fs/promises';
import {
  resolveScanMaxBytes,
  resolveScanTimeoutMs,
  resolveSignatureMaxAgeHours,
} from './scan-limits.js';
import { baseResult, type FileScanner, type ScanResult } from './types.js';

export type ClamavDaemonConfig = {
  host: string;
  port: number;
  timeoutMs: number;
  maxBytes: number;
  signatureMaxAgeHours: number;
  /** Optional path to daily.cvd/daily.cld for freshness (local volume). */
  dbPath?: string;
};

function readConfig(env: NodeJS.ProcessEnv = process.env): ClamavDaemonConfig | null {
  const host = (env.CLAMAV_DAEMON_HOST ?? '').trim();
  if (!host) return null;
  // Fail closed: only loopback or explicit unix-style private hosts for local/dev.
  const allowed =
    host === '127.0.0.1' || host === 'localhost' || host === '::1' || host.endsWith('.localhost');
  if (!allowed && env.CLAMAV_ALLOW_NON_LOOPBACK !== '1') {
    return null;
  }
  const port = Number(env.CLAMAV_DAEMON_PORT ?? '3310');
  if (!Number.isFinite(port) || port <= 0 || port > 65535) return null;
  const cfg: ClamavDaemonConfig = {
    host,
    port,
    timeoutMs: resolveScanTimeoutMs(env),
    maxBytes: resolveScanMaxBytes(env),
    signatureMaxAgeHours: resolveSignatureMaxAgeHours(env),
  };
  const dbPath = env.CLAMAV_DB_PATH?.trim();
  if (dbPath) cfg.dbPath = dbPath;
  return cfg;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function sendCommand(socket: Socket, command: Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    socket.on('data', (c) => chunks.push(c));
    socket.on('error', reject);
    socket.on('end', () => resolve(Buffer.concat(chunks).toString('utf8').trim()));
    socket.write(command);
  });
}

async function connect(host: string, port: number, timeoutMs: number): Promise<Socket> {
  return withTimeout(
    new Promise<Socket>((resolve, reject) => {
      const socket = createConnection({ host, port });
      socket.setTimeout(timeoutMs);
      socket.once('connect', () => resolve(socket));
      socket.once('error', reject);
      socket.once('timeout', () => {
        socket.destroy();
        reject(new Error('clamd connection timed out'));
      });
    }),
    timeoutMs,
    'clamd connect',
  );
}

/**
 * ClamAV VERSION reply looks like:
 *   ClamAV 1.4.2/27456/Mon Oct 21 07:42:00 2024
 * Fields: engine / signature DB version / signature publish timestamp.
 */
function parseVersionReply(raw: string): {
  engineVersion?: string;
  signatureVersion?: string;
  signatureAgeHours?: number | null;
} {
  const parts = raw.split('/').map((p) => p.trim());
  const out: {
    engineVersion?: string;
    signatureVersion?: string;
    signatureAgeHours?: number | null;
  } = {};
  if (parts[0]) out.engineVersion = parts[0];
  if (parts[1]) out.signatureVersion = parts[1];
  if (parts[2]) {
    const parsed = Date.parse(parts[2]);
    if (Number.isFinite(parsed)) {
      out.signatureAgeHours = (Date.now() - parsed) / 3_600_000;
    }
  }
  return out;
}

async function queryVersion(
  host: string,
  port: number,
  timeoutMs: number,
): Promise<{
  raw: string;
  engineVersion?: string;
  signatureVersion?: string;
  signatureAgeHours?: number | null;
}> {
  const socket = await connect(host, port, timeoutMs);
  try {
    // zVERSION null-terminated
    const raw = await withTimeout(
      sendCommand(socket, Buffer.from('zVERSION\0')),
      timeoutMs,
      'VERSION',
    );
    socket.end();
    const parsed = parseVersionReply(raw);
    return { raw, ...parsed };
  } finally {
    socket.destroy();
  }
}

async function signatureAgeHoursFromDb(dbPath: string | undefined): Promise<number | null> {
  if (!dbPath) return null;
  const candidates = ['daily.cvd', 'daily.cld', 'main.cvd', 'main.cld'];
  let newest: number | null = null;
  for (const name of candidates) {
    const full = `${dbPath.replace(/[/\\]$/, '')}/${name}`;
    try {
      await access(full);
      const st = await stat(full);
      const age = (Date.now() - st.mtimeMs) / 3_600_000;
      if (newest === null || age < newest) newest = age;
    } catch {
      /* try next */
    }
  }
  return newest;
}

/**
 * ClamAV daemon client using the INSTREAM protocol over a private TCP endpoint.
 * Never shells out; never uses client-controlled paths.
 */
export class ClamavDaemonScanner implements FileScanner {
  readonly engine = 'clamav_daemon';

  constructor(private readonly config: ClamavDaemonConfig) {}

  static fromEnv(env: NodeJS.ProcessEnv = process.env): ClamavDaemonScanner | null {
    const cfg = readConfig(env);
    return cfg ? new ClamavDaemonScanner(cfg) : null;
  }

  async scan(bytes: Buffer, _contentType: string): Promise<ScanResult> {
    const started = Date.now();
    if (bytes.length > this.config.maxBytes) {
      return baseResult({
        status: 'failed',
        engine: this.engine,
        detail: 'File exceeds scanner size limit',
        bytes,
        authorizesAcceptance: false,
        scanDurationMs: Date.now() - started,
      });
    }

    try {
      const version = await queryVersion(this.config.host, this.config.port, this.config.timeoutMs);
      const dbAge = await signatureAgeHoursFromDb(this.config.dbPath);
      // Prefer on-disk DB mtime when mounted; otherwise use VERSION publish date.
      const ageHours = dbAge !== null ? dbAge : (version.signatureAgeHours ?? null);
      // Fail closed when neither DB path nor VERSION date can prove freshness.
      const ageKnown = ageHours !== null;
      const ageOk = ageKnown && ageHours <= this.config.signatureMaxAgeHours;

      const socket = await connect(this.config.host, this.config.port, this.config.timeoutMs);
      try {
        const chunks: Buffer[] = [];
        const responsePromise = new Promise<string>((resolve, reject) => {
          socket.on('data', (c) => chunks.push(c));
          socket.on('error', reject);
          socket.on('end', () => resolve(Buffer.concat(chunks).toString('utf8').trim()));
        });

        // zINSTREAM\0 then length-prefixed chunks (network order), ending with 0 length.
        socket.write(Buffer.from('zINSTREAM\0'));
        const chunkSize = 64 * 1024;
        for (let offset = 0; offset < bytes.length; offset += chunkSize) {
          const slice = bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length));
          const header = Buffer.alloc(4);
          header.writeUInt32BE(slice.length, 0);
          socket.write(header);
          socket.write(slice);
        }
        const zero = Buffer.alloc(4);
        zero.writeUInt32BE(0, 0);
        socket.write(zero);

        const raw = await withTimeout(responsePromise, this.config.timeoutMs, 'INSTREAM');
        socket.end();

        const meta = {
          signatureVersion: version.signatureVersion ?? version.raw,
          signatureAgeHours: ageHours,
          scanDurationMs: Date.now() - started,
          ...(version.engineVersion ? { engineVersion: version.engineVersion } : {}),
        };
        if (/\bOK$/i.test(raw) || /stream:\s*OK/i.test(raw)) {
          if (!ageOk) {
            return baseResult({
              status: 'unavailable',
              engine: this.engine,
              detail: ageKnown
                ? `ClamAV signatures stale (${ageHours?.toFixed(1)}h > ${this.config.signatureMaxAgeHours}h)`
                : 'ClamAV signature freshness unverifiable (no DB path / VERSION date)',
              bytes,
              authorizesAcceptance: false,
              ...meta,
            });
          }
          return baseResult({
            status: 'clean',
            engine: this.engine,
            detail: `ClamAV daemon clean (${version.raw})`,
            bytes,
            authorizesAcceptance: true,
            ...meta,
          });
        }
        if (/FOUND/i.test(raw)) {
          return baseResult({
            status: 'infected',
            engine: this.engine,
            detail: `ClamAV infected: ${raw.slice(0, 200)}`,
            bytes,
            authorizesAcceptance: false,
            ...meta,
          });
        }
        return baseResult({
          status: 'failed',
          engine: this.engine,
          detail: `Unexpected ClamAV response: ${raw.slice(0, 200)}`,
          bytes,
          authorizesAcceptance: false,
          ...meta,
        });
      } finally {
        socket.destroy();
      }
    } catch (err) {
      return baseResult({
        status: 'unavailable',
        engine: this.engine,
        detail: `ClamAV daemon unavailable: ${err instanceof Error ? err.message : 'error'}`,
        bytes,
        authorizesAcceptance: false,
        scanDurationMs: Date.now() - started,
      });
    }
  }
}
