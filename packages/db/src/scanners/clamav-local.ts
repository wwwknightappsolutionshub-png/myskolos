import { spawn } from 'node:child_process';
import { access, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  resolveScanMaxBytes,
  resolveScanTimeoutMs,
  resolveSignatureMaxAgeHours,
} from './scan-limits.js';
import { baseResult, type FileScanner, type ScanResult } from './types.js';

export type ClamavLocalConfig = {
  /** Absolute path to clamscan executable — never from request input. */
  executablePath: string;
  timeoutMs: number;
  maxBytes: number;
  signatureMaxAgeHours: number;
  dbPath?: string;
};

function isSafeExecutablePath(p: string): boolean {
  if (!p || p.includes('\0') || p.includes('\n') || p.includes('\r')) return false;
  // Require absolute path to prevent PATH hijacking.
  if (!path.isAbsolute(p)) return false;
  const base = path.basename(p).toLowerCase();
  return base === 'clamscan' || base === 'clamscan.exe';
}

function readConfig(env: NodeJS.ProcessEnv = process.env): ClamavLocalConfig | null {
  const executablePath = (env.CLAMAV_CLAMSCAN_PATH ?? '').trim();
  if (!executablePath || !isSafeExecutablePath(executablePath)) return null;
  const cfg: ClamavLocalConfig = {
    executablePath,
    timeoutMs: resolveScanTimeoutMs(env),
    maxBytes: resolveScanMaxBytes(env),
    signatureMaxAgeHours: resolveSignatureMaxAgeHours(env),
  };
  const dbPath = env.CLAMAV_DB_PATH?.trim();
  if (dbPath) cfg.dbPath = dbPath;
  return cfg;
}

async function signatureAgeHoursFromDb(dbPath: string | undefined): Promise<number | null> {
  if (!dbPath) return null;
  const candidates = ['daily.cvd', 'daily.cld', 'main.cvd', 'main.cld'];
  let newest: number | null = null;
  for (const name of candidates) {
    const full = path.join(dbPath, name);
    try {
      await access(full);
      const st = await stat(full);
      const age = (Date.now() - st.mtimeMs) / 3_600_000;
      if (newest === null || age < newest) newest = age;
    } catch {
      /* next */
    }
  }
  return newest;
}

function parseClamVersionText(raw: string): {
  engineVersion?: string;
  signatureVersion?: string;
  signatureAgeHours?: number | null;
} {
  // Prefer the ClamAV x.y.z/sigver/date line when present.
  const line =
    raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => /^ClamAV\s+/i.test(l)) ?? raw.trim();
  const parts = line.split('/').map((p) => p.trim());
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

function runProcess(
  executablePath: string,
  args: string[],
  timeoutMs: number,
  stdinBytes?: Buffer,
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(executablePath, args, {
      shell: false,
      windowsHide: true,
      stdio: [stdinBytes ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`clamscan timed out (${args.join(' ')})`));
    }, timeoutMs);
    child.stdout?.on('data', (c: Buffer) => {
      stdout += c.toString('utf8');
    });
    child.stderr?.on('data', (c: Buffer) => {
      stderr += c.toString('utf8');
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    if (stdinBytes && child.stdin) {
      child.stdin.on('error', () => {
        /* Windows AV may reset the pipe for known test signatures; surface via exit/output. */
      });
      child.stdin.write(stdinBytes);
      child.stdin.end();
    }
  });
}

/**
 * Local standalone ClamAV (`clamscan`) fallback.
 * Prefer stdin (`-`) so content need not touch an opaque temp path; fall back to a
 * securely created opaque temp file when stdin scanning is unsupported.
 * Never uses a shell; executable path is fixed and absolute.
 */
export class ClamavLocalScanner implements FileScanner {
  readonly engine = 'clamav_local';

  constructor(private readonly config: ClamavLocalConfig) {}

  static fromEnv(env: NodeJS.ProcessEnv = process.env): ClamavLocalScanner | null {
    const cfg = readConfig(env);
    return cfg ? new ClamavLocalScanner(cfg) : null;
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

    let tempDir: string | undefined;
    try {
      await access(this.config.executablePath);

      const versionArgs = ['--version'];
      if (this.config.dbPath) {
        versionArgs.push(`--database=${this.config.dbPath}`);
      }
      const versionProc = await runProcess(
        this.config.executablePath,
        versionArgs,
        Math.min(this.config.timeoutMs, 15_000),
      );
      const versionInfo = parseClamVersionText(`${versionProc.stdout}\n${versionProc.stderr}`);
      const dbAge = await signatureAgeHoursFromDb(this.config.dbPath);
      const ageHours = dbAge !== null ? dbAge : (versionInfo.signatureAgeHours ?? null);
      const ageKnown = ageHours !== null;
      const ageOk = ageKnown && ageHours <= this.config.signatureMaxAgeHours;

      const baseArgs = ['--no-summary', '--stdout'];
      if (this.config.dbPath) {
        baseArgs.push(`--database=${this.config.dbPath}`);
      }

      // Prefer stdin — controlled args only; no client-derived paths.
      let { code, stdout, stderr } = await runProcess(
        this.config.executablePath,
        [...baseArgs, '-'],
        this.config.timeoutMs,
        bytes,
      );
      let combined = `${stdout}\n${stderr}`.trim();
      const stdinUnusable =
        /Can't open file or directory/i.test(combined) ||
        /Invalid argument/i.test(combined) ||
        (code !== 0 && code !== 1 && !/FOUND/i.test(combined));

      if (stdinUnusable) {
        tempDir = await mkdtemp(path.join(tmpdir(), 'myskolos-clam-'));
        const tempFile = path.join(tempDir, 'object.bin');
        await writeFile(tempFile, bytes, { flag: 'wx' });
        ({ code, stdout, stderr } = await runProcess(
          this.config.executablePath,
          [...baseArgs, tempFile],
          this.config.timeoutMs,
        ));
        combined = `${stdout}\n${stderr}`.trim();
      }

      const meta = {
        signatureAgeHours: ageHours,
        scanDurationMs: Date.now() - started,
        ...(versionInfo.engineVersion ? { engineVersion: versionInfo.engineVersion } : {}),
        ...(versionInfo.signatureVersion ? { signatureVersion: versionInfo.signatureVersion } : {}),
      };

      if (code === 1 || /FOUND/i.test(combined)) {
        return baseResult({
          status: 'infected',
          engine: this.engine,
          detail: `clamscan infected: ${combined.slice(0, 200)}`,
          bytes,
          authorizesAcceptance: false,
          ...meta,
        });
      }
      if (code === 0 && /:\s*OK\b/i.test(combined)) {
        if (!ageOk) {
          return baseResult({
            status: 'unavailable',
            engine: this.engine,
            detail: ageKnown
              ? `clamscan signatures stale (${ageHours?.toFixed(1)}h > ${this.config.signatureMaxAgeHours}h)`
              : 'clamscan signature freshness unverifiable',
            bytes,
            authorizesAcceptance: false,
            ...meta,
          });
        }
        return baseResult({
          status: 'clean',
          engine: this.engine,
          detail: `clamscan clean (${versionInfo.engineVersion ?? 'clamscan'})`,
          bytes,
          authorizesAcceptance: true,
          ...meta,
        });
      }
      // OS AV may block reading known test signatures from disk/stdin — never treat as clean.
      return baseResult({
        status: 'failed',
        engine: this.engine,
        detail: `clamscan exit ${code}: ${combined.slice(0, 200)}`,
        bytes,
        authorizesAcceptance: false,
        ...meta,
      });
    } catch (err) {
      return baseResult({
        status: 'unavailable',
        engine: this.engine,
        detail: `clamscan unavailable: ${err instanceof Error ? err.message : 'error'}`,
        bytes,
        authorizesAcceptance: false,
        scanDurationMs: Date.now() - started,
      });
    } finally {
      if (tempDir) {
        await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
      }
    }
  }
}
