import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TenantAccessError } from '../errors.js';
import { escapeCsvCell, validateDocumentUpload, validateImportUpload } from '../file-validation.js';
import { TestFixtureFileScanner, UnavailableFileScanner } from '../file-scan.js';

function pdfBytes(): Buffer {
  return Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'utf8');
}

function pngBytes(): Buffer {
  return Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]);
}

test('document upload accepts matching PDF magic and extension', () => {
  const v = validateDocumentUpload({
    originalFilename: 'policy.pdf',
    declaredMime: 'application/pdf',
    bytes: pdfBytes(),
    maxBytes: 1_000_000,
  });
  assert.equal(v.kind, 'pdf');
  assert.equal(v.detectedMime, 'application/pdf');
});

test('document upload rejects content mismatch; strips path components from filename', () => {
  assert.throws(
    () =>
      validateDocumentUpload({
        originalFilename: 'evil.exe.pdf',
        declaredMime: 'application/pdf',
        bytes: Buffer.from('MZ not a pdf'),
        maxBytes: 1_000_000,
      }),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'FILE_SIGNATURE_REJECTED',
  );
  const v = validateDocumentUpload({
    originalFilename: '../etc/passwd.pdf',
    declaredMime: 'application/pdf',
    bytes: pdfBytes(),
    maxBytes: 1_000_000,
  });
  assert.equal(v.safeOriginalFilename, 'passwd.pdf');
  const crlf = validateDocumentUpload({
    originalFilename: 'bad\r\nname.pdf',
    declaredMime: 'application/pdf',
    bytes: pdfBytes(),
    maxBytes: 1_000_000,
  });
  assert.equal(crlf.safeOriginalFilename, 'badname.pdf');
  assert.doesNotMatch(crlf.safeOriginalFilename, /\r|\n/);
});

test('document upload rejects oversized and disallowed types', () => {
  assert.throws(
    () =>
      validateDocumentUpload({
        originalFilename: 'big.pdf',
        declaredMime: 'application/pdf',
        bytes: pdfBytes(),
        maxBytes: 4,
      }),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'FILE_TOO_LARGE',
  );
  assert.throws(
    () =>
      validateDocumentUpload({
        originalFilename: 'note.html',
        declaredMime: 'text/html',
        bytes: Buffer.from('<html></html>'),
        maxBytes: 1_000_000,
      }),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'FILE_TYPE_REJECTED',
  );
  assert.ok(pngBytes().length > 0);
});

test('XLS/ODS imports stay fail-closed; XLSX requires a ZIP signature', () => {
  assert.throws(
    () =>
      validateImportUpload({
        originalFilename: 'students.xls',
        declaredMime: 'application/vnd.ms-excel',
        bytes: Buffer.from('PK\x03\x04'),
        maxBytes: 1_000_000,
      }),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'IMPORT_XLSX_DEFERRED',
  );
  const ok = validateImportUpload({
    originalFilename: 'students.xlsx',
    declaredMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    bytes: Buffer.from('PK\x03\x04rest'),
    maxBytes: 1_000_000,
  });
  assert.equal(ok.kind, 'xlsx');
  assert.throws(
    () =>
      validateImportUpload({
        originalFilename: 'students.xlsx',
        declaredMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        bytes: Buffer.from('not-a-zip'),
        maxBytes: 1_000_000,
      }),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'FILE_SIGNATURE_REJECTED',
  );
});

test('CSV import validation and formula-cell escaping', () => {
  const csv = Buffer.from('given_name,family_name\nAda,Lovelace\n', 'utf8');
  const v = validateImportUpload({
    originalFilename: 'students.csv',
    declaredMime: 'text/csv',
    bytes: csv,
    maxBytes: 1_000_000,
  });
  assert.equal(v.kind, 'csv');
  assert.equal(escapeCsvCell('=1+1'), "'=1+1");
  assert.equal(escapeCsvCell('+cmd'), "'+cmd");
  assert.equal(escapeCsvCell('\t=cmd'), "'\t=cmd");
  assert.equal(escapeCsvCell(' =HYPERLINK("x")'), `"' =HYPERLINK(""x"")"`);
  assert.equal(escapeCsvCell('safe'), 'safe');
});

test('unavailable scanner fails closed; test_fixture only outside production', async () => {
  const unavailable = new UnavailableFileScanner();
  const u = await unavailable.scan();
  assert.equal(u.status, 'unavailable');

  const prev = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  const fixture = new TestFixtureFileScanner();
  const ok = await fixture.scan(Buffer.from('x'), 'application/pdf');
  assert.equal(ok.status, 'clean');
  process.env.NODE_ENV = 'production';
  const blocked = await fixture.scan(Buffer.from('x'), 'application/pdf');
  assert.equal(blocked.status, 'unavailable');
  process.env.NODE_ENV = prev;
});
