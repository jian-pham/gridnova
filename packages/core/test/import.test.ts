import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildXlsx, createGrid, readXlsx, type Grid, type GridOptions } from '../src';
import { crc32 } from '../src/export/zip';

interface Row {
  id: number;
  name: string;
  qty: number | null;
  date: string;
  vip: boolean;
  status: string;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'id', type: 'number' },
      { field: 'name', header: 'Customer', required: true },
      { field: 'qty', type: 'number' },
      { field: 'date', type: 'date' },
      { field: 'vip', type: 'boolean' },
      {
        field: 'status',
        type: 'select',
        options: [
          { value: 'new', label: 'New' },
          { value: 'paid', label: 'Paid' },
        ],
      },
    ],
    rowData: [{ id: 1, name: 'Ann', qty: 1, date: '2026-01-02', vip: false, status: 'new' }],
    getRowId: (r) => r.id,
    editable: true,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const file = (text: string, name = 'data.csv') => new File([text], name);

/** A ZIP with deflated entries, as Excel writes it. */
async function deflatedZip(entries: Record<string, string>): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const raw = enc.encode(text);
    const deflate = new CompressionStream('deflate-raw');
    const writer = deflate.writable.getWriter();
    void writer.write(raw);
    void writer.close();
    const data = new Uint8Array(await new Response(deflate.readable).arrayBuffer());
    const n = enc.encode(name);
    const local = new Uint8Array(30 + n.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, 8, true);
    lv.setUint32(14, crc32(raw), true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, n.length, true);
    local.set(n, 30);
    const dir = new Uint8Array(46 + n.length);
    const dv = new DataView(dir.buffer);
    dv.setUint32(0, 0x02014b50, true);
    dv.setUint16(10, 8, true);
    dv.setUint32(16, crc32(raw), true);
    dv.setUint32(20, data.length, true);
    dv.setUint32(24, raw.length, true);
    dv.setUint16(28, n.length, true);
    dv.setUint32(42, offset, true);
    dir.set(n, 46);
    parts.push(local, data);
    central.push(dir);
    offset += local.length + data.length;
  }
  const size = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, central.length, true);
  ev.setUint16(10, central.length, true);
  ev.setUint32(12, size, true);
  ev.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let p = 0;
  for (const part of all) {
    out.set(part, p);
    p += part.length;
  }
  return out;
}

describe('import', () => {
  it('adds CSV rows by header, typed, tracked and validated', async () => {
    grid = make();
    const onImport = vi.fn();
    grid.on('imported', onImport);
    const result = await grid.importFile(
      file(
        '﻿id;Customer;QTY;date;vip;status;extra\n2;Bob;"1.234,5";2026-03-04;yes;Paid;x\n\n3;;7;;0;new;\n',
      ),
    );
    expect(result).toEqual({
      added: 2,
      updated: 0,
      deleted: 0,
      skipped: 1,
      errors: 1,
      unmatched: ['extra'],
    });
    expect(onImport).toHaveBeenCalledWith(expect.objectContaining({ added: 2, errors: 1 }));
    const rows = grid.getRowData();
    expect(rows[1]).toMatchObject({
      id: 2,
      name: 'Bob',
      date: '2026-03-04',
      vip: true,
      status: 'paid',
    });
    expect(typeof rows[1].qty).toBe('number');
    expect(rows[2]).toMatchObject({ id: 3, name: '', vip: false, status: 'new' });
    expect(grid.getChanges().added).toHaveLength(2);
    expect(grid.getNode(3)!.errors?.name).toBeTruthy(); // Customer is required
    grid.undo();
    expect(grid.getRowData()).toHaveLength(1);
  });

  it('updates rows by key, adds the rest, or replaces everything', () => {
    grid = make();
    const table = [
      ['id', 'name', 'qty'],
      [1, 'Ann B', 5],
      [9, 'New', 2],
    ];
    expect(grid.importRows(table, { mode: 'update' })).toMatchObject({ added: 1, updated: 1 });
    expect(grid.getRowData().map((r) => `${r.id} ${r.name} ${r.qty}`)).toEqual([
      '1 Ann B 5',
      '9 New 2',
    ]);
    expect(grid.getNode(1)!.state).toBe('changed');

    const r = grid.importRows([['Customer'], ['Zed']], { mode: 'replace' });
    expect(r).toMatchObject({ added: 1, deleted: 2 });
    expect(grid.getRowData().map((x) => x.name)).toEqual(['Zed']);
    expect(() => grid.importRows([['name'], ['x']], { mode: 'update' })).toThrow(/key/);
  });

  it('maps columns without headers, or by name, and can be cancelled', () => {
    grid = make();
    grid.importRows([[7, 'Seven', 3]], { header: false });
    expect(grid.getNode(7)!.data).toMatchObject({ name: 'Seven', qty: 3 });
    grid.importRows([['Kunde'], ['Eve']], { columns: { Kunde: 'name' } });
    expect(grid.getRowData().at(-1)!.name).toBe('Eve');
    grid.on('beforeImport', (e) => e.cancel());
    expect(grid.importRows([['name'], ['No']]).added).toBe(0);
  });

  it('reads .xlsx files: strings, numbers, dates and booleans', async () => {
    const bytes = buildXlsx({
      name: 'Data',
      columns: [
        { header: 'id' },
        { header: 'Customer' },
        { header: 'date', numFmt: 'yyyy-mm-dd' },
        { header: 'vip' },
      ],
      rows: [[5, 'Xavier', new Date(2026, 4, 6), true]],
    });
    expect(await readXlsx(bytes)).toEqual([
      ['id', 'Customer', 'date', 'vip'],
      [5, 'Xavier', new Date(2026, 4, 6), true],
    ]);
    grid = make();
    await grid.importFile(new File([bytes as BlobPart], 'orders.xlsx'));
    expect(grid.getNode(5)!.data).toMatchObject({ name: 'Xavier', date: '2026-05-06', vip: true });
  });

  it('reads deflated .xlsx files with shared strings, as Excel writes them', async () => {
    const bytes = await deflatedZip({
      'xl/workbook.xml':
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="worksheet" Target="worksheets/data.xml"/></Relationships>',
      'xl/sharedStrings.xml':
        '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>name</t></si><si><r><t>Mi</t></r><r><t>nh</t></r></si></sst>',
      'xl/styles.xml':
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>',
      'xl/worksheets/data.xml':
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>when</t></is></c></row><row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3"><v>2.5</v></c><c r="C3" s="1"><v>46000</v></c></row></sheetData></worksheet>',
    });
    const cells = await readXlsx(bytes);
    expect(cells[0]).toEqual(['name', null, 'when']);
    expect(cells[1]).toEqual([null, null, null]);
    expect(cells[2][0]).toBe('Minh');
    expect(cells[2][1]).toBe(2.5);
    expect((cells[2][2] as Date).getFullYear()).toBe(2025);
  });
});
