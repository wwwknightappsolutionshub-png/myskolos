import assert from 'node:assert/strict';
import { test } from 'node:test';
import ExcelJS from 'exceljs';
import { TenantAccessError } from '../errors.js';
import {
  buildXlsxBuffer,
  cellValueToString,
  parseXlsxImportTable,
} from '../xlsx-workbook.js';

test('xlsx parse preserves text identifiers, dates, and cached formula results', async () => {
  const bytes = await buildXlsxBuffer(
    ['given_name', 'phone', 'date_of_birth'],
    [['Ada', '08030000000', '2014-03-03']],
  );
  const table = await parseXlsxImportTable(bytes);
  assert.deepEqual(table.headers, ['given_name', 'phone', 'date_of_birth']);
  assert.equal(table.rows[0]?.[1], '08030000000');
  assert.equal(table.rows[0]?.[2], '2014-03-03');

  assert.equal(cellValueToString({ formula: '1+1', result: 2 }), '2');
  assert.throws(
    () => cellValueToString({ formula: '1+1' }),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'IMPORT_FORMULA_UNCACHED',
  );
  assert.equal(cellValueToString(new Date(Date.UTC(2014, 2, 3))), '2014-03-03');
});

test('xlsx rejects corrupt workbooks, empty sheets, and macros', async () => {
  await assert.rejects(
    () => parseXlsxImportTable(Buffer.from('PK\x03\x04not-a-workbook')),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'IMPORT_WORKBOOK_INVALID',
  );
  const empty = new ExcelJS.Workbook();
  empty.addWorksheet('Empty');
  const emptyBuf = Buffer.from(await empty.xlsx.writeBuffer());
  await assert.rejects(
    () => parseXlsxImportTable(emptyBuf),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'IMPORT_EMPTY',
  );
  const withMacro = Buffer.concat([
    await buildXlsxBuffer(['a', 'b'], [['1', '2']]),
    Buffer.from('vbaProject.bin'),
  ]);
  await assert.rejects(
    () => parseXlsxImportTable(withMacro),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'IMPORT_MACRO_REJECTED',
  );
});
