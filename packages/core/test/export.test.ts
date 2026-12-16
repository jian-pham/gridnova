import { describe, expect, it } from 'vitest';
import { parseDelimited, toDelimited } from '../src/export/delimited';
import { buildXlsx, colName } from '../src/export/xlsx';
import { crc32 } from '../src/export/zip';

describe('delimited text', () => {
  it('round-trips quotes, tabs and line breaks', () => {
    const rows = [
      ['a', 'b "q"', 'multi\nline'],
      ['1', '', 'x\ty'],
    ];
    expect(parseDelimited(toDelimited(rows))).toEqual(rows);
  });

  it('drops the trailing line break Excel adds', () => {
    expect(parseDelimited('1\t2\r\n3\t4\r\n')).toEqual([
      ['1', '2'],
      ['3', '4'],
    ]);
  });
});

describe('xlsx', () => {
  it('names columns like Excel', () => {
    expect([0, 25, 26, 27, 701, 702].map(colName)).toEqual(['A', 'Z', 'AA', 'AB', 'ZZ', 'AAA']);
  });

  it('computes standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789')).toString(16)).toBe('cbf43926');
  });

  it('writes a zip package with the expected parts', () => {
    const bytes = buildXlsx({
      name: 'Data',
      columns: [{ header: 'Name' }, { header: 'Amount', numFmt: '#,##0.00' }],
      rows: [
        ['Ann', 12.5],
        ['<b&>', null],
      ],
    });
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain('xl/worksheets/sheet1.xml');
    expect(text).toContain('&lt;b&amp;&gt;');
    expect(text).toContain('formatCode="#,##0.00"');
  });
});
