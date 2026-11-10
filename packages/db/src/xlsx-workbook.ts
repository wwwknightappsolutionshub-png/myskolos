import { Readable } from 'node:stream';
import ExcelJS from 'exceljs';
import { TenantAccessError } from './errors.js';
import { resolveImportMaxRows } from './file-limits.js';

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX_COLUMNS = 80;

export type ImportTable = {
  headers: string[];
  rows: string[][];
};

export function looksLikeZip(bytes: Buffer): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07) &&
    (bytes[3] === 0x04 || bytes[3] === 0x06 || bytes[3] === 0x08)
  );
}

function ymdUtc(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formulaResult(value: { result?: unknown }): string {
  if (value.result !== undefined && value.result !== null) {
    return cellValueToString(value.result);
  }
  throw new TenantAccessError(
    'IMPORT_FORMULA_UNCACHED',
    'A formula cell has no cached result; MySkolOS does not execute spreadsheet formulas',
  );
}

export function cellValueToString(value: unknown): string {
  if (value == null || value === '') return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    if (Number.isInteger(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER) return String(value);
    return String(value);
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) return ymdUtc(value);
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    if (Array.isArray(rec.richText)) {
      return rec.richText
        .map((part) =>
          part && typeof part === 'object' && 'text' in part ? String((part as { text?: unknown }).text ?? '') : '',
        )
        .join('')
        .trim();
    }
    if (typeof rec.text === 'string' && ('hyperlink' in rec || 'tooltip' in rec)) {
      return rec.text.trim();
    }
    if ('error' in rec) return '';
    if ('formula' in rec || 'sharedFormula' in rec) {
      return formulaResult(rec);
    }
    if ('result' in rec) return cellValueToString(rec.result);
  }
  return String(value).trim();
}

function pickWorksheet(workbook: ExcelJS.Workbook): ExcelJS.Worksheet {
  const visible = workbook.worksheets.find((ws) => ws.state === 'visible');
  const sheet = visible ?? workbook.worksheets[0];
  if (!sheet) {
    throw new TenantAccessError('IMPORT_WORKBOOK_EMPTY', 'Workbook has no worksheets');
  }
  return sheet;
}

export async function parseXlsxImportTable(
  bytes: Buffer,
  maxRows = resolveImportMaxRows(),
): Promise<ImportTable> {
  if (!looksLikeZip(bytes)) {
    throw new TenantAccessError('FILE_SIGNATURE_REJECTED', 'Content is not an XLSX workbook');
  }
  if (bytes.includes(Buffer.from('vbaProject.bin'))) {
    throw new TenantAccessError('IMPORT_MACRO_REJECTED', 'Workbooks with macros are not accepted');
  }
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.read(Readable.from(bytes));
  } catch {
    throw new TenantAccessError('IMPORT_WORKBOOK_INVALID', 'Workbook could not be read');
  }
  const sheet = pickWorksheet(workbook);
  const matrix: string[][] = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const cells: string[] = [];
    const max = Math.min(row.cellCount, MAX_COLUMNS);
    for (let i = 1; i <= max; i++) {
      cells.push(cellValueToString(row.getCell(i).value));
    }
    if (cells.some((c) => c !== '')) matrix.push(cells);
  });
  if (matrix.length < 2) {
    throw new TenantAccessError(
      'IMPORT_EMPTY',
      'Workbook must include a header row and at least one data row',
    );
  }
  const headers = matrix[0]!.map((h) => h.trim());
  if (headers.every((h) => !h)) {
    throw new TenantAccessError('IMPORT_HEADER_MISSING', 'Header row is empty');
  }
  const rows = matrix.slice(1);
  if (rows.length > maxRows) {
    throw new TenantAccessError('IMPORT_TOO_MANY_ROWS', `Row limit is ${maxRows}`);
  }
  const width = headers.length;
  return {
    headers,
    rows: rows.map((r) => {
      const next = r.slice(0, width);
      while (next.length < width) next.push('');
      return next;
    }),
  };
}

export async function buildXlsxBuffer(
  headers: string[],
  rows: string[][],
  sheetName = 'Import',
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  sheet.addRow(headers);
  for (const row of rows) sheet.addRow(row);
  const buf = await workbook.xlsx.writeBuffer();
  return Buffer.from(buf);
}
