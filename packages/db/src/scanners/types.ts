import { createHash } from 'node:crypto';

/**
 * DB-persisted scan statuses (school_documents.scan_status check constraint).
 * `clean` may only be written when a trusted malware engine authorized acceptance.
 */
export type ScanStatus = 'pending' | 'clean' | 'infected' | 'failed' | 'unavailable';

/** Built-in safety outcomes — never alone authorize acceptance. */
export type BuiltinVerdict =
  'ok' | 'suspicious' | 'invalid' | 'unsupported' | 'inconclusive' | 'infected' | 'error';

export interface ScanResult {
  status: ScanStatus;
  engine: string;
  detail: string;
  /** SHA-256 of the exact bytes scanned. */
  contentSha256: string;
  /** True only when a trusted malware engine returned a fresh clean verdict. */
  authorizesAcceptance: boolean;
  engineVersion?: string;
  signatureVersion?: string;
  signatureAgeHours?: number | null;
  builtinVerdict?: BuiltinVerdict;
  scanDurationMs?: number;
}

export interface FileScanner {
  readonly engine: string;
  scan(bytes: Buffer, contentType: string): Promise<ScanResult>;
}

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function baseResult(input: {
  status: ScanStatus;
  engine: string;
  detail: string;
  bytes?: Buffer;
  contentSha256?: string;
  authorizesAcceptance?: boolean;
  engineVersion?: string;
  signatureVersion?: string;
  signatureAgeHours?: number | null;
  builtinVerdict?: BuiltinVerdict;
  scanDurationMs?: number;
}): ScanResult {
  const contentSha256 =
    input.contentSha256 ?? (input.bytes ? sha256Hex(input.bytes) : sha256Hex(Buffer.alloc(0)));
  const result: ScanResult = {
    status: input.status,
    engine: input.engine,
    detail: input.detail,
    contentSha256,
    authorizesAcceptance: input.authorizesAcceptance === true,
  };
  if (input.engineVersion !== undefined) result.engineVersion = input.engineVersion;
  if (input.signatureVersion !== undefined) result.signatureVersion = input.signatureVersion;
  if (input.signatureAgeHours !== undefined) result.signatureAgeHours = input.signatureAgeHours;
  if (input.builtinVerdict !== undefined) result.builtinVerdict = input.builtinVerdict;
  if (input.scanDurationMs !== undefined) result.scanDurationMs = input.scanDurationMs;
  return result;
}

/** EICAR standard antivirus test string (synthetic). */
export const EICAR_SIGNATURE =
  'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
