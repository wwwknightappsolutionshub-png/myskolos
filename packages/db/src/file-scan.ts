/**
 * Malware / content-safety scanning for private uploads.
 *
 * Gitleaks is NOT a malware scanner.
 * Default mode is `unavailable` — fail closed for publication/download.
 *
 * Modes:
 * - unavailable: never clean
 * - test_fixture: labeled non-production adapter only (NOT malware AV)
 * - orchestrated: built-in safety + ClamAV daemon + local clamscan fallback
 *
 * Built-in no-match results never authorize acceptance.
 */

export type { ScanStatus, ScanResult, FileScanner, BuiltinVerdict } from './scanners/types.js';
export { EICAR_SIGNATURE } from './scanners/types.js';
export { BuiltInDocumentSafetyScanner } from './scanners/builtin-document-safety.js';
export { ClamavDaemonScanner } from './scanners/clamav-daemon.js';
export { ClamavLocalScanner } from './scanners/clamav-local.js';
export { OrchestratingFileScanner } from './scanners/orchestrator.js';

import { baseResult, type FileScanner, type ScanResult } from './scanners/types.js';
import { OrchestratingFileScanner } from './scanners/orchestrator.js';

export class UnavailableFileScanner implements FileScanner {
  readonly engine = 'unavailable';
  async scan(bytes: Buffer = Buffer.alloc(0)): Promise<ScanResult> {
    return baseResult({
      status: 'unavailable',
      engine: this.engine,
      detail: 'No malware scanner configured; publication fails closed',
      bytes,
      authorizesAcceptance: false,
    });
  }
}

/**
 * Test/local fixture scanner. Rejected in production.
 * Does NOT detect malware. Forbidden as a silent fallback when ClamAV fails.
 */
export class TestFixtureFileScanner implements FileScanner {
  readonly engine = 'test_fixture';
  async scan(bytes: Buffer, contentType: string): Promise<ScanResult> {
    if (process.env.NODE_ENV === 'production') {
      return baseResult({
        status: 'unavailable',
        engine: this.engine,
        detail: 'test_fixture scanner is forbidden in production',
        bytes,
        authorizesAcceptance: false,
      });
    }
    return baseResult({
      status: 'clean',
      engine: this.engine,
      detail: `Fixture accept for ${contentType} (not a malware product)`,
      bytes,
      authorizesAcceptance: true,
    });
  }
}

export function resolveFileScanner(env: NodeJS.ProcessEnv = process.env): FileScanner {
  const mode = (env.FILE_SCANNER ?? 'unavailable').trim().toLowerCase();
  if (mode === 'test_fixture') {
    return new TestFixtureFileScanner();
  }
  if (mode === 'orchestrated' || mode === 'clamav') {
    return new OrchestratingFileScanner(env);
  }
  // Never silently activate test_fixture when ClamAV is missing.
  return new UnavailableFileScanner();
}

let scannerSingleton: FileScanner | undefined;

export function getFileScanner(env: NodeJS.ProcessEnv = process.env): FileScanner {
  if (!scannerSingleton) scannerSingleton = resolveFileScanner(env);
  return scannerSingleton;
}

export function resetFileScannerForTests(): void {
  scannerSingleton = undefined;
}

/** True when a scan result may promote a document out of quarantine. */
export function scanAuthorizesAcceptance(scan: ScanResult): boolean {
  return scan.status === 'clean' && scan.authorizesAcceptance === true;
}
