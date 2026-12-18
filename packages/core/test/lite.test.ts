import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as full from '../src';
import * as liteEntry from '../src/lite';
import * as modulesEntry from '../src/modules';

type Lite = typeof import('../src/lite');
type Modules = typeof import('../src/modules');

interface Row {
  id: number;
  name: string;
  qty: number;
  total?: unknown;
}

const rowData: Row[] = [
  { id: 1, name: 'Ann', qty: 2 },
  { id: 2, name: 'Bob', qty: 5 },
];

let lite: Lite;
let mods: Modules;
const hosts: HTMLElement[] = [];
const grids: Array<{ destroy(): void }> = [];

/** `src/lite` and `src/modules` in a module graph of their own: no module registered yet. */
beforeEach(async () => {
  vi.resetModules();
  lite = await import('../src/lite');
  mods = await import('../src/modules');
});

afterEach(() => {
  for (const g of grids.splice(0)) g.destroy();
  for (const h of hosts.splice(0)) h.remove();
  vi.restoreAllMocks();
});

function make(options: Partial<full.GridOptions<Row>> = {}) {
  const h = document.createElement('div');
  document.body.appendChild(h);
  hosts.push(h);
  const grid = lite.createGrid<Row>(h, {
    columns: [{ field: 'name' }, { field: 'qty', type: 'number' }],
    rowData,
    getRowId: (r) => r.id,
    ...options,
  });
  grids.push(grid);
  return grid;
}

describe('gridnova/lite (101)', () => {
  it('shows, sorts, filters and edits rows without any module', () => {
    const grid = make({ editable: true });
    expect(grid.root.querySelectorAll('.gn-row').length).toBeGreaterThan(0);
    grid.setSortModel([{ colId: 'qty', dir: 'desc' }]);
    expect(grid.getDisplayedRows().map((r) => r.name)).toEqual(['Bob', 'Ann']);
    grid.setValue(1, 'qty', 7);
    expect(grid.getValue(1, 'qty')).toBe(7);
    expect(grid.getCsv()).toContain('Ann');
  });

  it('throws an error naming the import for a feature whose module is missing', () => {
    const grid = make();
    const cases: Array<[() => unknown, string]> = [
      [() => grid.getExcelBytes(), "import { excelModule } from 'gridnova/modules/excel'"],
      [() => grid.getExcelSheet(), 'excelModule'],
      [() => grid.getPdfBytes(), "import { pdfModule } from 'gridnova/modules/pdf'"],
      [() => grid.getWordBytes(), "import { wordModule } from 'gridnova/modules/word'"],
      [() => grid.openChart(), "import { chartsModule } from 'gridnova/modules/charts'"],
      [
        () => grid.setPivot({ rows: ['name'], values: [{ field: 'qty' }] }),
        "import { pivotModule } from 'gridnova/modules/pivot'",
      ],
      [() => grid.getSelectionHtml(), "from 'gridnova/modules/clipboard-html'"],
      [() => grid.getAgentTools(), "import { aiModule } from 'gridnova/modules/ai'"],
    ];
    grid.setSelectedRange({ startRow: 0, endRow: 0, startCol: 0, endCol: 1 });
    for (const [call, text] of cases) expect(call).toThrow(text);
    expect(() => make({ smartPaste: async () => [] })).toThrow('aiModule');
  });

  it('runs a feature once its module is passed in `modules`, and only that one', () => {
    const grid = make({ modules: [mods.excelModule] });
    const bytes = grid.getExcelBytes();
    expect([bytes[0], bytes[1]]).toEqual([0x50, 0x4b]); // a zip
    expect(() => grid.getPdfBytes()).toThrow('pdfModule');
    expect(() => make().getExcelBytes()).toThrow('excelModule');
  });

  it('gives every grid made after registerModules the modules', () => {
    lite.registerModules(mods.pdfModule, mods.wordModule);
    const grid = make();
    expect(new TextDecoder().decode(grid.getPdfBytes().slice(0, 5))).toBe('%PDF-');
    expect(grid.getWordBytes()[0]).toBe(0x50);
  });

  it('works out operators without the formula module, and built-in functions with it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const columns: full.ColumnDef<Row>[] = [
      { field: 'qty', type: 'number' },
      { field: 'total', formulas: true },
    ];
    const plain = make({ columns, rowData: [{ id: 1, name: 'a', qty: 3, total: '=A1*2' }] });
    expect(plain.getValue(1, 'total')).toBe(6);
    plain.setValue(1, 'total', '=SUM(A1,1)');
    expect(plain.getValue(1, 'total')).toBe('#NAME?');
    expect(warn.mock.calls[0]?.[0]).toContain('formulaModule');
    const rich = make({
      columns,
      rowData: [{ id: 1, name: 'a', qty: 3, total: '=SUM(A1,1)' }],
      modules: [mods.formulaModule],
    });
    expect(rich.getValue(1, 'total')).toBe(4);
  });

  it('copies plain text only without the rich clipboard module', () => {
    const grid = make();
    grid.setSelectedRange({ startRow: 0, endRow: 1, startCol: 0, endCol: 1 });
    grid.root.focus();
    const data = new Map<string, string>();
    const event = new Event('copy', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(event, 'clipboardData', {
      value: { setData: (type: string, value: string) => data.set(type, value) },
    });
    document.dispatchEvent(event);
    expect(data.get('text/plain')).toContain('Ann');
    expect(data.has('text/html')).toBe(false);
  });

  it("offers only the export formats whose module the grid has in the toolbar's menu", () => {
    const grid = make({ toolbar: ['export'], modules: [mods.pdfModule] });
    grid.root.querySelector<HTMLElement>('.gn-toolbar [data-id="export"]')!.click();
    const ids = [...document.querySelectorAll('.gn-menu [data-id^="export:"]')].map((e) =>
      e.getAttribute('data-id'),
    );
    document.querySelectorAll('.gn-menu').forEach((m) => m.remove());
    expect(ids).toEqual(['export:csv', 'export:pdf', 'export:print']);
  });
});

describe('entry points', () => {
  it('the gridnova entry has every module registered', () => {
    const h = document.createElement('div');
    document.body.appendChild(h);
    hosts.push(h);
    const grid = full.createGrid(h, { columns: [{ field: 'a' }], rowData: [{ a: 1 }] });
    grids.push(grid);
    expect(grid.getPdfBytes().length).toBeGreaterThan(0);
  });

  it('every export of gridnova is in gridnova/lite or gridnova/modules, as the same value', () => {
    const lost: string[] = [];
    for (const [name, value] of Object.entries(full)) {
      const there =
        name in liteEntry
          ? (liteEntry as Record<string, unknown>)[name]
          : (modulesEntry as Record<string, unknown>)[name];
      if (there !== value) lost.push(name);
    }
    expect(lost).toEqual([]);
  });

  it('gridnova/lite exports nothing gridnova does not', () => {
    expect(Object.keys(liteEntry).filter((k) => !(k in full))).toEqual([]);
  });
});
