import {
  EICAR_SIGNATURE,
  baseResult,
  type BuiltinVerdict,
  type FileScanner,
  type ScanResult,
} from './types.js';

const PDF_ACTIVE_PATTERNS = [
  /\/JavaScript\b/i,
  /\/JS\b/,
  /\/OpenAction\b/i,
  /\/Launch\b/i,
  /\/EmbeddedFile\b/i,
  /\/RichMedia\b/i,
  /\/AA\b/,
];

/** Max bytes inspected for PDF active-content heuristics (DoS bound). */
const PDF_INSPECT_MAX = 512 * 1024;

/**
 * Supplementary document safety scanner.
 * Finds EICAR, MIME/structure issues and risky PDF indicators.
 * A no-match / ok result MUST NOT authorize acceptance by itself.
 */
export class BuiltInDocumentSafetyScanner implements FileScanner {
  readonly engine = 'builtin_document_safety';

  async scan(bytes: Buffer, contentType: string): Promise<ScanResult> {
    const started = Date.now();
    try {
      if (bytes.includes(Buffer.from(EICAR_SIGNATURE, 'ascii'))) {
        return this.finish(bytes, 'infected', 'infected', 'EICAR test signature detected', started);
      }

      const mime = contentType.toLowerCase().split(';')[0]!.trim();
      if (mime === 'application/pdf' || bytes.subarray(0, 5).toString('ascii') === '%PDF-') {
        return this.inspectPdf(bytes, started);
      }
      if (mime === 'image/jpeg' || (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) {
        return this.inspectJpeg(bytes, started);
      }
      if (
        mime === 'image/png' ||
        (bytes.length >= 8 &&
          bytes[0] === 0x89 &&
          bytes[1] === 0x50 &&
          bytes[2] === 0x4e &&
          bytes[3] === 0x47)
      ) {
        return this.inspectPng(bytes, started);
      }
      if (
        mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
        mime === 'application/zip' ||
        (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b)
      ) {
        if (!(bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b)) {
          return this.finish(bytes, 'failed', 'invalid', 'XLSX ZIP signature mismatch', started);
        }
        if (bytes.includes(Buffer.from('vbaProject.bin'))) {
          return this.finish(bytes, 'failed', 'suspicious', 'Workbook contains VBA project', started);
        }
        return this.finish(
          bytes,
          'unavailable',
          'inconclusive',
          'Built-in XLSX inspection found no known indicators (non-authorizing)',
          started,
        );
      }
      if (mime === 'text/csv' || mime === 'application/csv' || mime === 'text/plain') {
        // CSV: no authorizing malware verdict from built-in alone.
        return this.finish(
          bytes,
          'unavailable',
          'inconclusive',
          'Built-in CSV inspection found no known indicators (non-authorizing)',
          started,
        );
      }
      return this.finish(
        bytes,
        'failed',
        'unsupported',
        `Unsupported content type for built-in: ${mime}`,
        started,
      );
    } catch (err) {
      return this.finish(
        bytes,
        'failed',
        'error',
        `Built-in scanner error: ${err instanceof Error ? err.message : 'unknown'}`,
        started,
      );
    }
  }

  private inspectPdf(bytes: Buffer, started: number): ScanResult {
    if (bytes.length < 5 || bytes.subarray(0, 5).toString('ascii') !== '%PDF-') {
      return this.finish(bytes, 'failed', 'invalid', 'PDF magic mismatch', started);
    }
    const sample = bytes.subarray(0, Math.min(bytes.length, PDF_INSPECT_MAX)).toString('latin1');
    for (const pattern of PDF_ACTIVE_PATTERNS) {
      if (pattern.test(sample)) {
        return this.finish(
          bytes,
          'failed',
          'suspicious',
          `PDF contains risky active-content indicator (${pattern.source})`,
          started,
        );
      }
    }
    // Bounded structural sanity: expect EOF marker somewhere in trailing window.
    const tail = bytes.subarray(Math.max(0, bytes.length - 1024)).toString('latin1');
    if (!/%%EOF/.test(tail) && bytes.length > 64) {
      return this.finish(
        bytes,
        'failed',
        'suspicious',
        'PDF missing %%EOF in trailing window',
        started,
      );
    }
    return this.finish(
      bytes,
      'unavailable',
      'ok',
      'Built-in PDF inspection found no known indicators (non-authorizing)',
      started,
    );
  }

  private inspectJpeg(bytes: Buffer, started: number): ScanResult {
    if (!(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) {
      return this.finish(bytes, 'failed', 'invalid', 'JPEG SOI mismatch', started);
    }
    // Look for EOI within last 64 bytes (common) or scan bounded markers.
    const hasEoi =
      bytes.includes(Buffer.from([0xff, 0xd9])) ||
      bytes.subarray(Math.max(0, bytes.length - 64)).includes(Buffer.from([0xff, 0xd9]));
    if (!hasEoi && bytes.length > 128) {
      return this.finish(bytes, 'failed', 'suspicious', 'JPEG missing EOI marker', started);
    }
    return this.finish(
      bytes,
      'unavailable',
      'ok',
      'Built-in JPEG inspection found no known indicators (non-authorizing)',
      started,
    );
  }

  private inspectPng(bytes: Buffer, started: number): ScanResult {
    const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (bytes.length < 24 || !bytes.subarray(0, 8).equals(sig)) {
      return this.finish(bytes, 'failed', 'invalid', 'PNG signature mismatch', started);
    }
    const ihdr = bytes.subarray(12, 16).toString('ascii');
    if (ihdr !== 'IHDR') {
      return this.finish(bytes, 'failed', 'invalid', 'PNG missing IHDR chunk', started);
    }
    return this.finish(
      bytes,
      'unavailable',
      'ok',
      'Built-in PNG inspection found no known indicators (non-authorizing)',
      started,
    );
  }

  private finish(
    bytes: Buffer,
    status: ScanResult['status'],
    builtinVerdict: BuiltinVerdict,
    detail: string,
    started: number,
  ): ScanResult {
    return baseResult({
      status,
      engine: this.engine,
      detail,
      bytes,
      authorizesAcceptance: false,
      builtinVerdict,
      scanDurationMs: Date.now() - started,
    });
  }
}
