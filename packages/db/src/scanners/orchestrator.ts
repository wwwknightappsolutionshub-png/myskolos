import { BuiltInDocumentSafetyScanner } from './builtin-document-safety.js';
import { ClamavDaemonScanner } from './clamav-daemon.js';
import { ClamavLocalScanner } from './clamav-local.js';
import { resolveScanConcurrency, ScanConcurrencyGate } from './scan-limits.js';
import { baseResult, sha256Hex, type FileScanner, type ScanResult } from './types.js';

/**
 * Central DOC-01 scan policy:
 * 1) Built-in safety (never authorizes alone)
 * 2) ClamAV daemon if configured
 * 3) Local clamscan fallback if daemon unavailable
 * 4) Accept only when a trusted ClamAV engine returns clean with fresh signatures
 *
 * Infection from any stage is final. Errors/unavailable never become clean.
 * Built-in ok/no-match cannot authorize acceptance.
 */
export class OrchestratingFileScanner implements FileScanner {
  readonly engine = 'orchestrated';

  private readonly gate: ScanConcurrencyGate;
  private readonly builtin: BuiltInDocumentSafetyScanner;
  private readonly daemon: ClamavDaemonScanner | null;
  private readonly local: ClamavLocalScanner | null;

  constructor(
    env: NodeJS.ProcessEnv = process.env,
    deps?: {
      builtin?: BuiltInDocumentSafetyScanner;
      daemon?: ClamavDaemonScanner | null;
      local?: ClamavLocalScanner | null;
    },
  ) {
    this.gate = new ScanConcurrencyGate(resolveScanConcurrency(env));
    this.builtin = deps?.builtin ?? new BuiltInDocumentSafetyScanner();
    this.daemon =
      deps && 'daemon' in deps ? (deps.daemon ?? null) : ClamavDaemonScanner.fromEnv(env);
    this.local = deps && 'local' in deps ? (deps.local ?? null) : ClamavLocalScanner.fromEnv(env);
  }

  async scan(bytes: Buffer, contentType: string): Promise<ScanResult> {
    return this.gate.run(() => this.scanUnlocked(bytes, contentType));
  }

  private async scanUnlocked(bytes: Buffer, contentType: string): Promise<ScanResult> {
    const hash = sha256Hex(bytes);
    const started = Date.now();
    const notes: string[] = [];

    const builtin = await this.builtin.scan(bytes, contentType);
    notes.push(`builtin=${builtin.builtinVerdict ?? builtin.status}`);

    if (builtin.status === 'infected' || builtin.builtinVerdict === 'infected') {
      return baseResult({
        status: 'infected',
        engine: `${this.engine}+${builtin.engine}`,
        detail: `Built-in infected: ${builtin.detail}`,
        contentSha256: hash,
        authorizesAcceptance: false,
        ...(builtin.builtinVerdict ? { builtinVerdict: builtin.builtinVerdict } : {}),
        scanDurationMs: Date.now() - started,
      });
    }
    if (
      builtin.builtinVerdict === 'suspicious' ||
      builtin.builtinVerdict === 'invalid' ||
      builtin.builtinVerdict === 'error' ||
      builtin.status === 'failed'
    ) {
      return baseResult({
        status: 'failed',
        engine: `${this.engine}+${builtin.engine}`,
        detail: `Built-in blocked acceptance: ${builtin.detail}`,
        contentSha256: hash,
        authorizesAcceptance: false,
        ...(builtin.builtinVerdict ? { builtinVerdict: builtin.builtinVerdict } : {}),
        scanDurationMs: Date.now() - started,
      });
    }
    // builtin ok / inconclusive / unavailable → continue; NEVER authorize yet.

    let malware: ScanResult | null = null;

    if (this.daemon) {
      malware = await this.daemon.scan(bytes, contentType);
      notes.push(`daemon=${malware.status}`);
      if (malware.status === 'infected') {
        return this.finalize(malware, hash, notes, started, builtin.builtinVerdict);
      }
      if (malware.authorizesAcceptance && malware.status === 'clean') {
        return this.finalize(malware, hash, notes, started, builtin.builtinVerdict);
      }
      // unavailable/failed → try local; do not treat as clean
    } else {
      notes.push('daemon=skipped');
    }

    if (this.local) {
      malware = await this.local.scan(bytes, contentType);
      notes.push(`local=${malware.status}`);
      if (malware.status === 'infected') {
        return this.finalize(malware, hash, notes, started, builtin.builtinVerdict);
      }
      if (malware.authorizesAcceptance && malware.status === 'clean') {
        return this.finalize(malware, hash, notes, started, builtin.builtinVerdict);
      }
    } else {
      notes.push('local=skipped');
    }

    // No trusted clean verdict.
    return baseResult({
      status: 'unavailable',
      engine: this.engine,
      detail: `No trusted ClamAV clean verdict; quarantining. [${notes.join('; ')}] Built-in was non-authorizing (${builtin.builtinVerdict ?? 'n/a'}).`,
      contentSha256: hash,
      authorizesAcceptance: false,
      ...(builtin.builtinVerdict ? { builtinVerdict: builtin.builtinVerdict } : {}),
      scanDurationMs: Date.now() - started,
      ...(malware?.engineVersion ? { engineVersion: malware.engineVersion } : {}),
      ...(malware?.signatureVersion ? { signatureVersion: malware.signatureVersion } : {}),
      signatureAgeHours: malware?.signatureAgeHours ?? null,
    });
  }

  private finalize(
    malware: ScanResult,
    hash: string,
    notes: string[],
    started: number,
    builtinVerdict: ScanResult['builtinVerdict'],
  ): ScanResult {
    // Positive infection cannot be overridden later (already enforced by order).
    // Ensure content hash matches the scanned bytes.
    if (malware.contentSha256 !== hash) {
      return baseResult({
        status: 'failed',
        engine: this.engine,
        detail: 'Scanner content hash mismatch',
        contentSha256: hash,
        authorizesAcceptance: false,
        ...(builtinVerdict ? { builtinVerdict } : {}),
        scanDurationMs: Date.now() - started,
      });
    }
    const out: ScanResult = {
      ...malware,
      engine: `${this.engine}+${malware.engine}`,
      detail: `${malware.detail} [${notes.join('; ')}]`,
      contentSha256: hash,
      authorizesAcceptance: malware.status === 'clean' && malware.authorizesAcceptance === true,
      scanDurationMs: Date.now() - started,
    };
    if (builtinVerdict) out.builtinVerdict = builtinVerdict;
    return out;
  }
}
