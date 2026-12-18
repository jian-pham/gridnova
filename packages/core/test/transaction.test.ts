import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type ColumnDef, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  region: string;
  qty: number;
  parentId?: number | null;
}

let host: HTMLElement;
let grid: Grid<Row>;

const rows = (): Row[] => [
  { id: 1, name: 'Ann', region: 'North', qty: 10 },
  { id: 2, name: 'Bob', region: 'South', qty: 20 },
  { id: 3, name: 'Cid', region: 'North', qty: 30 },
];

function make(extra: Partial<GridOptions<Row>> = {}, columns?: ColumnDef<Row>[]) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: columns ?? [
      { field: 'name', header: 'Name' },
      { field: 'region', header: 'Region' },
      { field: 'qty', header: 'Qty', type: 'number', aggregate: 'sum' },
    ],
    rowData: rows(),
    getRowId: (r) => r.id,
    editable: true,
    ...extra,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const names = () => grid.getDisplayedRows().map((r) => r.name);
const node = (id: number) => grid.getNode(id)!;
const core = () => (grid as any).core;

describe('applyTransaction', () => {
  it('adds, updates and removes without counting as changes or undo steps', () => {
    make();
    const result = grid.applyTransaction({
      add: [{ id: 4, name: 'Dee', region: 'West', qty: 5 }],
      update: [{ id: 2, qty: 25 }],
      remove: [3],
    });
    expect(result.added.map((n) => n.id)).toEqual(['4']);
    expect(result.updated.map((n) => n.id)).toEqual(['2']);
    expect(result.removed.map((n) => n.id)).toEqual(['3']);
    expect(result.notFound).toEqual([]);
    expect(names()).toEqual(['Ann', 'Bob', 'Dee']);
    expect(grid.getValue(2, 'qty')).toBe(25);
    expect(grid.getValue(2, 'name')).toBe('Bob'); // fields not sent stay
    expect(grid.hasChanges()).toBe(false);
    expect(node(4).state).toBe('normal');
    expect(grid.canUndo).toBe(false);
  });

  it('reports ids it does not know and ignores them', () => {
    make();
    const result = grid.applyTransaction({ update: [{ id: 9, qty: 1 }], remove: [8] });
    expect(result.notFound.sort()).toEqual(['8', '9']);
    expect(names()).toEqual(['Ann', 'Bob', 'Cid']);
  });

  it('treats an added row with a known id as an update', () => {
    make();
    const result = grid.applyTransaction({
      add: [{ id: 1, name: 'Anna', region: 'North', qty: 10 }],
    });
    expect(result.added).toEqual([]);
    expect(result.updated.map((n) => n.id)).toEqual(['1']);
    expect(grid.getRowData()).toHaveLength(3);
    expect(grid.getValue(1, 'name')).toBe('Anna');
  });

  it('fires no cellValueChanged but tells what it did', () => {
    make();
    const changed = vi.fn();
    const applied = vi.fn();
    const removed = vi.fn();
    grid.on('cellValueChanged', changed);
    grid.on('transactionApplied', applied);
    grid.on('rowsRemoved', removed);
    grid.applyTransaction({ update: [{ id: 1, qty: 11 }], remove: [2] });
    expect(changed).not.toHaveBeenCalled();
    expect(applied).toHaveBeenCalledOnce();
    expect(removed.mock.calls[0][0].nodes.map((n: { id: string }) => n.id)).toEqual(['2']);
  });

  it('keeps the user’s value and moves the baseline under it', () => {
    make();
    grid.setValue(1, 'qty', 99); // the user's change
    grid.applyTransaction({ update: [{ id: 1, qty: 10, name: 'Ann B.' }] });
    // server did not change qty: no conflict; name was not touched: takes the server value
    expect(grid.getValue(1, 'qty')).toBe(99);
    expect(grid.getValue(1, 'name')).toBe('Ann B.');
    expect(node(1).state).toBe('changed');
    expect(node(1).conflicts).toBeUndefined();
    expect(grid.getChanges().changed).toEqual([
      expect.objectContaining({ name: 'Ann B.', qty: 99 }),
    ]);
    grid.revertChanges();
    expect(grid.getValue(1, 'name')).toBe('Ann B.'); // revert goes back to the server's row
    expect(grid.getValue(1, 'qty')).toBe(10);
  });

  it('marks a conflict when both sides changed a cell differently', async () => {
    make();
    const seen = vi.fn();
    grid.on('cellConflict', seen);
    grid.setValue(1, 'qty', 99);
    grid.applyTransaction({ update: [{ id: 1, qty: 50 }] });
    expect(grid.getValue(1, 'qty')).toBe(99);
    expect(node(1).conflicts).toEqual({ qty: { local: 99, server: 50 } });
    expect(seen).toHaveBeenCalledWith(
      expect.objectContaining({ colId: 'qty', localValue: 99, serverValue: 50 }),
    );
    await new Promise((r) => requestAnimationFrame(r));
    expect(host.querySelectorAll('.gn-cell-conflict')).toHaveLength(1);
    // writing the cell again settles it
    grid.setValue(1, 'qty', 50);
    expect(node(1).conflicts).toBeUndefined();
    expect(node(1).state).toBe('normal'); // back to the (new) baseline
  });

  it('settles a row the server brought to the user’s values', () => {
    make();
    grid.setValue(1, 'qty', 99);
    grid.applyTransaction({ update: [{ id: 1, qty: 99 }] });
    expect(node(1).state).toBe('normal');
    expect(grid.hasChanges()).toBe(false);
  });

  it('removes a row the user changed and keeps undo away from it', () => {
    make();
    grid.setValue(1, 'qty', 99);
    grid.setValue(2, 'qty', 77);
    grid.applyTransaction({ remove: [{ id: 1 } as Row] });
    expect(names()).toEqual(['Bob', 'Cid']);
    expect(grid.getChanges().changed).toHaveLength(1);
    grid.undo(); // undoes Bob's change; Ann's is gone with her row
    expect(grid.getValue(2, 'qty')).toBe(20);
    expect(grid.canUndo).toBe(false);
  });

  it('follows sorting, filtering, grouping and totals', () => {
    make({ groupBy: ['region'], groupDefaultExpanded: true });
    grid.setSortModel([{ colId: 'qty', dir: 'desc' }]);
    grid.applyTransaction({
      add: [{ id: 4, name: 'Dee', region: 'South', qty: 100 }],
      update: [{ id: 1, region: 'South' }],
    });
    const shown = core().display.rows.map((n: any) =>
      n.group ? `${n.group.key}:${n.group.aggregates.qty}` : n.data.name,
    );
    expect(shown).toEqual(['North:30', 'Cid', 'South:130', 'Dee', 'Bob', 'Ann']);
    expect(core().display.totals.qty).toBe(160);
    grid.setColumnFilter('region', { op: 'equals', value: 'North' });
    grid.applyTransaction({ update: [{ id: 2, region: 'North' }] });
    expect(names()).toEqual(['Cid', 'Bob']); // still sorted by qty, descending
  });

  it('adds rows under their parent with flat tree data', () => {
    make({
      rowData: [
        { id: 1, name: 'Root', region: '', qty: 0, parentId: null },
        { id: 2, name: 'Child', region: '', qty: 0, parentId: 1 },
      ],
      treeData: { parentIdField: 'parentId', defaultExpanded: true },
    });
    grid.applyTransaction({ add: [{ id: 3, name: 'New child', region: '', qty: 0, parentId: 1 }] });
    expect(node(3).parent?.id).toBe('1');
    expect(node(3).level).toBe(1);
    grid.applyTransaction({ remove: [1] });
    expect(grid.getRowData()).toEqual([]);
  });

  it('flashes the changed cells when asked', () => {
    make();
    grid.applyTransaction({ update: [{ id: 1, qty: 15 }] }, { flash: true });
    const marks = core().flash.marks as Map<unknown, Map<string, { kind: string }>>;
    expect(marks.get(node(1))?.get('qty')?.kind).toBe('up');
  });

  it('does not flash by default', () => {
    make();
    grid.applyTransaction({ update: [{ id: 1, qty: 15 }] });
    expect(core().flash.marks.size).toBe(0);
  });

  it('rechecks cells that were marked invalid', () => {
    make({}, [
      { field: 'name', header: 'Name', required: true },
      { field: 'qty', header: 'Qty', type: 'number' },
    ]);
    grid.setValue(1, 'name', '');
    expect(node(1).errors?.name).toBe('Name is required');
    grid.applyTransaction({ update: [{ id: 1, name: 'Ann' }] });
    // the user cleared it: the user's empty value stays, so does the mark
    expect(node(1).errors?.name).toBe('Name is required');
    // a cell the user did not touch takes the server value, and its mark goes
    grid.setValue(2, 'qty', 1);
    grid.applyTransaction({ update: [{ id: 2, name: '' }] });
    grid.validate({ focus: false });
    expect(node(2).errors?.name).toBe('Name is required');
    grid.applyTransaction({ update: [{ id: 2, name: 'Bob' }] });
    expect(node(2).errors).toBeUndefined();
  });
});

describe('applyTransaction with an open editor', () => {
  const input = () => host.querySelector<HTMLInputElement>('.gn-editor')!;

  it('leaves the editor open while other rows update, and keeps what was typed', () => {
    make();
    grid.startEditing(0, 0);
    input().value = 'Annie';
    grid.applyTransaction({
      update: [
        { id: 2, qty: 21 },
        { id: 3, qty: 31 },
      ],
    });
    expect(grid.isEditing).toBe(true);
    expect(input().value).toBe('Annie');
    expect(grid.getValue(2, 'qty')).toBe(21);
    // the other rows show the new values, the totals moved
    expect(host.querySelector('.gn-row[data-r="1"] .gn-cell[data-c="2"]')!.textContent).toBe('21');
    expect(core().display.totals.qty).toBe(62);
    grid.stopEditing();
    expect(grid.getValue(1, 'name')).toBe('Annie');
  });

  it('takes a server value under the editor: stale when not typed over, a conflict when it was', () => {
    make();
    grid.startEditing(0, 2);
    grid.applyTransaction({ update: [{ id: 1, qty: 11 }] });
    expect(grid.isEditing).toBe(true);
    expect(input().classList.contains('gn-editor-stale')).toBe(true);
    grid.stopEditing(true);

    const seen: unknown[] = [];
    grid.on('cellConflict', (e) => seen.push(e.serverValue));
    grid.startEditing(1, 2);
    input().value = '99';
    grid.applyTransaction({ update: [{ id: 2, qty: 22 }] });
    expect(grid.isEditing).toBe(true);
    expect(seen).toEqual([22]);
    expect(node(2).conflicts?.qty).toEqual({ local: 99, server: 22 });
  });

  it('commits the editor first when rows are added or removed', () => {
    make();
    grid.startEditing(0, 0);
    input().value = 'Annie';
    grid.applyTransaction({ remove: [3] });
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'name')).toBe('Annie');
  });
});

describe('transactions with notes and formats', () => {
  it('drops the undo steps of notes and formats on rows a transaction removed', () => {
    make();
    grid.setNote(3, 'name', 'call back');
    grid.setCellFormat([{ rowId: 3, colId: 'qty' }], { bold: true });
    grid.setNote(1, 'name', 'vip');
    grid.applyTransaction({ remove: [3] });
    grid.undo(); // the note on row 1
    expect(grid.getNote(1, 'name')).toBeNull();
    expect(grid.canUndo).toBe(false); // row 3's steps are gone with it
  });
});

describe('applyTransaction draws changed values in place', () => {
  const cellEl = (r: number, c: number) =>
    host.querySelector<HTMLElement>(`.gn-body .gn-row[data-r="${r}"] .gn-cell[data-c="${c}"]`)!;
  const headerCell = () => host.querySelector('.gn-header-cell')!;

  it('keeps the row, cell and header elements and writes the new values into them', () => {
    make();
    const head = headerCell();
    const qty = cellEl(1, 2);
    const name = cellEl(1, 0);
    const other = cellEl(0, 2);
    const total = () => host.querySelector('.gn-footer')!.textContent;
    expect(total()).toContain('60');
    grid.applyTransaction({ update: [{ id: 2, qty: 25 }] });
    expect(cellEl(1, 2)).toBe(qty);
    expect(cellEl(1, 0)).toBe(name);
    expect(cellEl(0, 2)).toBe(other);
    expect(headerCell()).toBe(head);
    expect(qty.textContent).toBe('25');
    expect(total()).toContain('65');
  });

  it('works the rows out again when a sorted or filtered field changes', () => {
    make();
    grid.setSortModel([{ colId: 'qty', dir: 'asc' }]);
    grid.applyTransaction({ update: [{ id: 1, qty: 50 }] });
    expect(names()).toEqual(['Bob', 'Cid', 'Ann']);
    expect(cellEl(2, 0).textContent).toBe('Ann');
    grid.setColumnFilter('region', { op: 'equals', value: 'North' });
    grid.applyTransaction({ update: [{ id: 3, region: 'South' }] });
    expect(names()).toEqual(['Ann']);
    expect(host.querySelectorAll('.gn-pane-center .gn-row').length).toBe(1);
  });

  it('keeps the cells when a sorted field changes but no row moves', () => {
    make();
    grid.setSortModel([{ colId: 'qty', dir: 'asc' }]);
    const el = cellEl(1, 2);
    grid.applyTransaction({ update: [{ id: 2, qty: 21 }] });
    expect(names()).toEqual(['Ann', 'Bob', 'Cid']);
    expect(cellEl(1, 2)).toBe(el);
    expect(el.textContent).toBe('21');
  });

  it('skips the row pipeline for fields no sort, filter or grouping reads', () => {
    make({ groupBy: ['region'], groupDefaultExpanded: true });
    grid.setSortModel([{ colId: 'name', dir: 'desc' }]);
    const compute = vi.spyOn(core().view, 'compute');
    grid.applyTransaction({ update: [{ id: 1, qty: 12 }] });
    expect(compute).not.toHaveBeenCalled();
    const north = core().display.rows.find((n: any) => n.group?.key === 'North');
    expect(north.group.aggregates.qty).toBe(42);
    expect(core().display.totals.qty).toBe(62);
    const groupRow = host.querySelector(`.gn-row[data-row-id="${north.id}"]`)!;
    expect(groupRow.textContent).toContain('42');
    grid.applyTransaction({ update: [{ id: 1, region: 'South' }] });
    expect(compute).toHaveBeenCalled();
  });

  it('updates the row state class, flash and conflict marks on the kept elements', () => {
    make({ flashChanges: true });
    grid.setValue(2, 'qty', 99);
    const row = host.querySelector('.gn-pane-center .gn-row[data-r="1"]')!;
    expect(row.classList.contains('gn-row-changed')).toBe(true);
    const qty = cellEl(1, 2);
    grid.applyTransaction({ update: [{ id: 2, qty: 50 }] });
    expect(cellEl(1, 2)).toBe(qty);
    expect(qty.classList.contains('gn-cell-conflict')).toBe(true);
    const name = cellEl(1, 0);
    grid.applyTransaction({ update: [{ id: 2, name: 'Bobby' }] });
    expect(cellEl(1, 0)).toBe(name);
    expect(name.classList.contains('gn-cell-flash')).toBe(true);
    // the server brings the user's value: the row is no longer changed
    grid.applyTransaction({ update: [{ id: 2, qty: 99 }] });
    expect(row.classList.contains('gn-row-changed')).toBe(false);
    expect(qty.classList.contains('gn-cell-conflict')).toBe(false);
  });

  it('redraws the rows in view in place for data bars that scale over the column', () => {
    make({}, [
      { field: 'name', header: 'Name' },
      { field: 'qty', header: 'Qty', type: 'number', renderer: 'bar' },
    ]);
    const other = cellEl(0, 1);
    const before = other.innerHTML;
    grid.applyTransaction({ update: [{ id: 3, qty: 300 }] });
    expect(cellEl(0, 1)).toBe(other);
    expect(other.innerHTML).not.toBe(before); // Ann's bar is shorter against the new max
  });

  it('applies remote cell changes in place too', () => {
    make();
    const qty = cellEl(0, 2);
    grid.applyRemoteChanges([{ rowId: 1, colId: 'qty', value: 11 }]);
    expect(cellEl(0, 2)).toBe(qty);
    expect(qty.textContent).toBe('11');
  });
});
