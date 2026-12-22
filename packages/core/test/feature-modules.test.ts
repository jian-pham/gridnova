// Feature modules with a service of their own (docs/MODULES.md, phase 0): the display grid
// has none, a grid gets one from `modules` or `registerModules`, and the core checks the
// module contract and the modules a module builds on.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GridModule } from '../src/core/modules';

type Display = typeof import('../src/display');
type Modules = typeof import('../src/modules');

interface Row {
  id: number;
  name: string;
}

let display: Display;
let mods: Modules;
const hosts: HTMLElement[] = [];
const grids: Array<{ destroy(): void }> = [];

/** `src/display` and `src/modules` in a module graph of their own: no module registered. */
beforeEach(async () => {
  vi.resetModules();
  display = await import('../src/display');
  mods = await import('../src/modules');
});

afterEach(() => {
  for (const g of grids.splice(0)) g.destroy();
  for (const h of hosts.splice(0)) h.remove();
  document.querySelectorAll('dialog').forEach((d) => d.remove());
});

function make(modules?: GridModule[]) {
  const h = document.createElement('div');
  document.body.appendChild(h);
  hosts.push(h);
  const grid = display.createGrid<Row>(h, {
    columns: [{ field: 'name', editable: true }],
    rowData: [{ id: 1, name: 'Ann' }],
    getRowId: (r) => r.id,
    modules,
  });
  grids.push(grid);
  return grid;
}

describe('feature modules', () => {
  it('the display grid has no row form, and says which import adds it', () => {
    const grid = make();
    expect(() => grid.openRowForm(1)).toThrow(
      "import { rowFormModule } from 'gridnova/modules/row-form'",
    );
  });

  it('a grid given the row form module opens the form', () => {
    const grid = make([mods.rowFormModule]);
    void grid.openRowForm(1);
    expect(document.querySelector('dialog')).not.toBeNull();
  });

  it('gridnova/lite registers the row form, as it always held it', async () => {
    const lite = await import('../src/lite');
    const h = document.createElement('div');
    document.body.appendChild(h);
    hosts.push(h);
    const grid = lite.createGrid<Row>(h, {
      columns: [{ field: 'name' }],
      rowData: [{ id: 1, name: 'Ann' }],
      getRowId: (r) => r.id,
    });
    grids.push(grid);
    void grid.openRowForm(1);
    expect(document.querySelector('dialog')).not.toBeNull();
  });

  it("closes the module's service with the grid", () => {
    const grid = make([mods.rowFormModule]);
    void grid.openRowForm(1);
    grid.destroy();
    expect(document.querySelector('dialog')).toBeNull();
  });

  it('a data source asks for the server rows module, also through setOptions', () => {
    const h = document.createElement('div');
    hosts.push(h);
    const dataSource = { getRows: async () => ({ rows: [], rowCount: 0 }) };
    expect(() => display.createGrid<Row>(h, { columns: [{ field: 'name' }], dataSource })).toThrow(
      "from 'gridnova/modules/server-rows'",
    );
    const grid = make();
    expect(() => grid.setOptions({ dataSource })).toThrow("from 'gridnova/modules/server-rows'");
    expect(() => grid.setOptions({ spreadsheet: true })).toThrow("from 'gridnova/modules/sheet'");
    expect(grid.refreshServerRows()).toBe(false);
    expect(() => grid.setPivot({ rows: ['name'], values: [] })).toThrow(
      "from 'gridnova/modules/pivot'",
    );
    expect(grid.getPivot()).toBeNull();
    grid.setPivot(null);
  });

  it('options that need a module ask for its import', () => {
    const cases: Array<[Partial<import('../src/types').GridOptions<Row>>, string]> = [
      [{ responsive: true }, 'responsive'],
      [{ flashChanges: true }, 'flash'],
      [{ treeData: { getChildren: async () => [] } }, 'lazy-tree'],
    ];
    for (const [extra, path] of cases) {
      const h = document.createElement('div');
      hosts.push(h);
      expect(() =>
        display.createGrid<Row>(h, { columns: [{ field: 'name' }], rowData: [], ...extra }),
      ).toThrow(`from 'gridnova/modules/${path}'`);
    }
    const grid = make();
    expect(() => grid.setAlignedGrids([make()])).toThrow("from 'gridnova/modules/aligned-grids'");
    expect(() => grid.flashCells()).toThrow("from 'gridnova/modules/flash'");
    expect(grid.getAlignedGrids()).toEqual([]);
  });

  it('a timeline column asks for the timeline module, also in a group and through setColumns', () => {
    const timeline = { colId: 'plan', renderer: 'timeline', timeline: { start: 'name' } };
    const h = document.createElement('div');
    hosts.push(h);
    expect(() =>
      display.createGrid<Row>(h, {
        columns: [{ field: 'name' }, { header: 'G', children: [timeline] }],
        rowData: [],
      }),
    ).toThrow("import { timelineModule } from 'gridnova/modules/timeline'");
    const grid = make();
    expect(() => grid.setColumns([timeline])).toThrow("from 'gridnova/modules/timeline'");
    const h2 = document.createElement('div');
    hosts.push(h2);
    document.body.appendChild(h2);
    const ok = display.createGrid<Row>(h2, {
      columns: [{ field: 'name' }, timeline],
      rowData: [{ id: 1, name: '2026-03-02' }],
      modules: [mods.timelineModule],
    });
    grids.push(ok);
    expect(h2.querySelectorAll('.gn-body .gn-timeline-milestone')).toHaveLength(1);
    expect(h2.querySelector('.gn-header-cell .gn-timeline-scale')).not.toBeNull();
  });

  it('a scheduler column asks for the scheduler module', () => {
    const scheduler = {
      colId: 'plan',
      renderer: 'scheduler',
      scheduler: { events: [{ resourceId: 1, title: 'Call', start: '2026-03-02T09:00' }] },
    };
    const h = document.createElement('div');
    hosts.push(h);
    expect(() =>
      display.createGrid<Row>(h, { columns: [{ field: 'name' }, scheduler], rowData: [] }),
    ).toThrow("import { schedulerModule } from 'gridnova/modules/scheduler'");
    const grid = make();
    expect(() => grid.setColumns([scheduler])).toThrow("from 'gridnova/modules/scheduler'");
    expect(() => grid.getSchedulerEvents('plan')).toThrow("from 'gridnova/modules/scheduler'");
    const h2 = document.createElement('div');
    hosts.push(h2);
    document.body.appendChild(h2);
    const ok = display.createGrid<Row>(h2, {
      columns: [{ field: 'name' }, scheduler],
      rowData: [{ id: 1, name: 'Ann' }],
      getRowId: (r) => r.id,
      modules: [mods.schedulerModule],
    });
    grids.push(ok);
    expect(h2.querySelectorAll('.gn-body .gn-sched-event')).toHaveLength(1);
    expect(h2.querySelector('.gn-header-cell .gn-sched-scale')).not.toBeNull();
  });

  it('spreadsheet mode asks for the sheet module', () => {
    const h = document.createElement('div');
    hosts.push(h);
    expect(() =>
      display.createGrid<Row>(h, { columns: [{ field: 'name' }], rowData: [], spreadsheet: true }),
    ).toThrow("from 'gridnova/modules/sheet'");
  });

  it('formulas ask for the formula engine module, also through setColumns and setOptions', () => {
    const columns = [{ field: 'name' }, { colId: 'twice', formula: 'id * 2' }];
    const h = document.createElement('div');
    hosts.push(h);
    expect(() => display.createGrid<Row>(h, { columns, rowData: [] })).toThrow(
      "import { formulaEngineModule } from 'gridnova/modules/formula-engine'",
    );
    const typed = [{ field: 'name', formulas: true }];
    expect(() => display.createGrid<Row>(h, { columns: typed, rowData: [] })).toThrow(
      "from 'gridnova/modules/formula-engine'",
    );
    const grid = make();
    expect(() => grid.setColumns(columns)).toThrow("from 'gridnova/modules/formula-engine'");
    expect(() => grid.setOptions({ names: { Rate: '0.1' } })).toThrow(
      "from 'gridnova/modules/formula-engine'",
    );
    expect(grid.getColumns().map((c) => c.colId)).toEqual(['name']);
  });

  it('a grid given the formula engine works formulas out; the functions are another module', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rowData = [{ id: 3, name: 'Ann' }];
    const columns = [
      { field: 'name' },
      { colId: 'twice', formula: 'id * 2' },
      { colId: 'sum', formula: 'SUM(id, 1)' },
    ];
    const h = document.createElement('div');
    document.body.appendChild(h);
    hosts.push(h);
    const grid = display.createGrid<Row>(h, {
      columns,
      rowData,
      getRowId: (r) => r.id,
      modules: [mods.formulaEngineModule],
    });
    grids.push(grid);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("from 'gridnova/modules/formulas'"));
    expect(grid.getValue(3, 'twice')).toBe(6);
    expect(grid.getValue(3, 'sum')).toBe('#NAME?');
    const h2 = document.createElement('div');
    hosts.push(h2);
    expect(() =>
      display.createGrid<Row>(h2, { columns, rowData, modules: [mods.formulaModule] }),
    ).toThrow("import { formulaEngineModule } from 'gridnova/modules/formula-engine'");
    warn.mockRestore();
  });

  it('the display grid has none of the bars, panels and dialogs, and asks for their imports', () => {
    const grid = make();
    const root = hosts.at(-1)!.querySelector('.gn-root')!;
    for (const cls of ['gn-toolbar', 'gn-group-panel', 'gn-statusbar', 'gn-side'])
      expect(root.querySelector(`.${cls}`)).toBeNull();
    expect(() => grid.openFind('Ann')).toThrow("from 'gridnova/modules/find'");
    expect(() => grid.openFilterBuilder()).toThrow("from 'gridnova/modules/filter-builder'");
    expect(() => grid.openSidePanel()).toThrow("from 'gridnova/modules/side-panel'");
    expect(() => grid.openNoteEditor(1, 'name')).toThrow("from 'gridnova/modules/note-editor'");
    expect(() => grid.importRows([['name'], ['Bob']])).toThrow("from 'gridnova/modules/import'");
    expect(() => grid.exportCsv()).toThrow("from 'gridnova/modules/export'");
    expect(() => grid.insertColumn('name')).toThrow("from 'gridnova/modules/sheet'");
    expect(root.querySelector('.gn-sheet-bar')).toBeNull();
    // rows still come and go, merges and their undo stay in the core
    expect(grid.addRows([{ id: 2, name: 'Bob' }])).toHaveLength(1);
    expect(grid.mergeCells({ startRow: 0, endRow: 1, startCol: 0, endCol: 0 })).toBe(true);
    expect(grid.getMergedCells()).toHaveLength(1);
    grid.undo();
    expect(grid.getMergedCells()).toHaveLength(0);
    // closing and asking what is open need no module
    grid.closeFind();
    grid.closeFilterBuilder();
    grid.closeSidePanel();
    expect(grid.getOpenSidePanel()).toBeNull();
  });

  it('the question input needs the status bar it lives in', () => {
    expect(() =>
      display.createGrid<Row>(document.body.appendChild(document.createElement('div')), {
        columns: [{ field: 'name' }],
        rowData: [],
        queryAssistant: async () => ({}),
        modules: [mods.aiModule],
      }),
    ).toThrow("from 'gridnova/modules/status-bar'");
  });

  it('puts the bars around the grid in their places, whatever order the modules come in', () => {
    make([
      mods.statusBarModule,
      mods.sheetModule,
      mods.sidePanelModule,
      mods.groupPanelModule,
      mods.toolbarModule,
    ]);
    const root = hosts.at(-1)!.querySelector('.gn-root')!;
    const order = [...root.children]
      .map((c) => c.className.split(' ')[0])
      .filter((c) =>
        [
          'gn-toolbar',
          'gn-sheet-bar',
          'gn-group-panel',
          'gn-scroller',
          'gn-pager',
          'gn-statusbar',
          'gn-live',
          'gn-side',
        ].includes(c),
      );
    expect(order).toEqual([
      'gn-toolbar',
      'gn-sheet-bar',
      'gn-group-panel',
      'gn-scroller',
      'gn-pager',
      'gn-statusbar',
      'gn-live',
      'gn-side',
    ]);
  });

  it('runs the lifecycle hooks of a module with them', () => {
    const seen: string[] = [];
    const probe = {
      name: 'liveViewport',
      create: () => ({
        attach: () => seen.push('attach'),
        ready: () => seen.push('ready'),
        beforeLayout: () => seen.push('beforeLayout'),
        laidOut: () => seen.push('laidOut'),
        redrawn: () => seen.push('redrawn'),
        painted: () => seen.push('painted'),
        optionsChanging: (o: object) => seen.push(`optionsChanging ${Object.keys(o)}`),
        optionsChanged: (o: object) => seen.push(`optionsChanged ${Object.keys(o)}`),
        destroy: () => seen.push('destroy'),
      }),
    } as unknown as GridModule;
    const grid = make([probe]);
    for (const hook of ['attach', 'beforeLayout', 'laidOut', 'redrawn', 'painted', 'ready'])
      expect(seen).toContain(hook);
    expect(seen.indexOf('attach')).toBeLessThan(seen.indexOf('beforeLayout'));
    expect(seen.indexOf('painted')).toBeLessThan(seen.indexOf('ready'));
    seen.length = 0;
    grid.setOptions({ rowHeight: 40 });
    expect(seen[0]).toBe('optionsChanging rowHeight');
    expect(seen.at(-1)).toBe('optionsChanged rowHeight');
    grid.destroy();
    expect(seen.at(-1)).toBe('destroy');
  });

  it('edits dates with the browser input and names the editors module for the rich editors', () => {
    const h = document.body.appendChild(document.createElement('div'));
    hosts.push(h);
    const grid = display.createGrid<{ id: number; d: string; tags: string[] }>(h, {
      columns: [
        { field: 'd', type: 'date', editable: true },
        { field: 'tags', editor: 'multiselect', editable: true, options: ['a', 'b'] },
      ],
      rowData: [{ id: 1, d: '2026-01-02', tags: ['a'] }],
      getRowId: (r) => r.id,
    });
    grids.push(grid);
    grid.startEditing(0, 0);
    expect(h.querySelector('input[type="date"]')).not.toBeNull();
    grid.stopEditing(true);
    expect(() => grid.startEditing(0, 1)).toThrow("from 'gridnova/modules/editors'");
  });

  it('shows the plain value for a renderer by name without its module, and warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const h = document.body.appendChild(document.createElement('div'));
    hosts.push(h);
    grids.push(
      display.createGrid<{ id: number; score: number }>(h, {
        columns: [{ field: 'score', renderer: 'rating' }],
        rowData: [
          { id: 1, score: 3 },
          { id: 2, score: 4 },
        ],
        getRowId: (r) => r.id,
      }),
    );
    expect(h.querySelector('.gn-rating')).toBeNull();
    expect(h.textContent).toContain('3');
    const calls = warn.mock.calls.filter((c) =>
      String(c[0]).includes('gridnova/modules/renderers'),
    );
    expect(calls).toHaveLength(1);
    warn.mockRestore();
  });

  it('refuses a module written for another contract', () => {
    const future = { ...mods.rowFormModule, contract: 2 } as GridModule;
    expect(() => make([future])).toThrow('module contract 2');
  });

  it('refuses a module without the modules it builds on, naming their imports', () => {
    const needy = { ...mods.rowFormModule, requires: ['excel'] } as GridModule;
    expect(() => make([needy])).toThrow(
      "the rowForm module needs the excel module (Excel export and import). Add `import { excelModule } from 'gridnova/modules/excel'`",
    );
    expect(() => make([needy, mods.excelModule])).not.toThrow();
  });
});
