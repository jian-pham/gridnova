import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type ColumnDef, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  qty: number;
  max: number;
  done: boolean;
  code: string;
}

let host: HTMLElement;
let grid: Grid<Row>;
let log: string[];

const columns: ColumnDef<Row>[] = [
  { field: 'id', editable: false },
  { field: 'name', header: 'Name', required: true },
  {
    field: 'qty',
    header: 'Qty',
    type: 'number',
    rules: [{ type: 'compare', op: '<=', column: 'max' }],
  },
  { field: 'max', header: 'Max', type: 'number' },
  { field: 'done', type: 'boolean' },
];

function make(extra: Partial<GridOptions<Row>> = {}, cols = columns) {
  host = document.createElement('div');
  document.body.appendChild(host);
  log = [];
  grid = createGrid<Row>(host, {
    columns: cols,
    rowData: [
      { id: 1, name: 'Ann', qty: 1, max: 5, done: false, code: 'a' },
      { id: 2, name: 'Bob', qty: 2, max: 5, done: true, code: 'b' },
      { id: 3, name: 'Cy', qty: 3, max: 5, done: false, code: 'c' },
    ],
    getRowId: (r) => r.id,
    editable: true,
    editType: 'row',
    ...extra,
  });
  grid.on('rowEditStart', (e) => log.push(`start ${e.node.id}`));
  grid.on('rowEditStop', (e) => log.push(`stop ${e.node.id}${e.cancelled ? ' cancelled' : ''}`));
  grid.on('editStart', () => log.push('cell start'));
  grid.on('validationError', (e) => log.push(`invalid ${e.colId} ${e.rejected}`));
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const editors = () => [...host.querySelectorAll<HTMLElement>('.gn-editor')];
const editorOf = (colId: string) => {
  const ci = grid.getColumns().findIndex((c) => c.colId === colId);
  return host.querySelector<HTMLInputElement>(`.gn-cell[data-c="${ci}"] > .gn-editor`)!;
};
const key = (target: EventTarget, k: string, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...init }));
const down = (target: Element) =>
  target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
const cell = (r: number, colId: string) => {
  const ci = grid.getColumns().findIndex((c) => c.colId === colId);
  return host.querySelector<HTMLElement>(`.gn-row[data-r="${r}"] .gn-cell[data-c="${ci}"]`)!;
};

describe('full-row editing', () => {
  it('Enter opens an editor in every editable cell, focused on the current one', () => {
    make();
    grid.setFocusedCell(1, 'qty');
    key(grid.elements.scroller, 'Enter');
    expect(grid.isRowEditing).toBe(true);
    expect(grid.isEditing).toBe(true);
    // name, qty, max, done; not the read-only id
    expect(editors()).toHaveLength(4);
    expect(document.activeElement).toBe(editorOf('qty'));
    expect(host.querySelectorAll('.gn-row-editing').length).toBeGreaterThan(0);
    expect(log).toEqual(['start 2']);
  });

  it('Enter saves every changed cell as one undo step', () => {
    make();
    grid.startRowEdit(1);
    expect(document.activeElement).toBe(editorOf('name'));
    editorOf('name').value = 'Anna';
    editorOf('qty').value = '4';
    const changes: string[] = [];
    grid.on('cellValuesChanged', (e) => changes.push(`${e.source}:${e.changes.length}`));
    key(editorOf('qty'), 'Enter');
    expect(grid.isRowEditing).toBe(false);
    expect(editors()).toHaveLength(0);
    expect(grid.getNode(1)!.data).toMatchObject({ name: 'Anna', qty: 4 });
    expect(changes).toEqual(['edit:2']);
    expect(log).toEqual(['start 1', 'stop 1']);
    grid.undo();
    expect(grid.getNode(1)!.data).toMatchObject({ name: 'Ann', qty: 1 });
  });

  it('Escape cancels the whole row', () => {
    make();
    grid.startRowEdit(2, 'qty');
    editorOf('name').value = 'Bobby';
    editorOf('qty').value = '3';
    key(editorOf('qty'), 'Escape');
    expect(grid.isRowEditing).toBe(false);
    expect(grid.getNode(2)!.data).toMatchObject({ name: 'Bob', qty: 2 });
    expect(log).toEqual(['start 2', 'stop 2 cancelled']);
  });

  it('Tab goes round the row editors', () => {
    make();
    grid.startRowEdit(1, 'max');
    key(editorOf('max'), 'Tab');
    expect(document.activeElement).toBe(editorOf('done'));
    expect(grid.getFocusedCell()?.colId).toBe('done');
    key(editorOf('done'), 'Tab');
    expect(document.activeElement).toBe(editorOf('name'));
    key(editorOf('name'), 'Tab', { shiftKey: true });
    expect(document.activeElement).toBe(editorOf('done'));
  });

  it('an invalid row stays open, cells marked, the first message shown', async () => {
    make();
    grid.startRowEdit(1);
    editorOf('name').value = '';
    editorOf('qty').value = '9'; // more than max (5)
    expect(grid.stopRowEdit()).toBe(false);
    expect(grid.isRowEditing).toBe(true);
    expect(editorOf('name').classList.contains('gn-editor-invalid')).toBe(true);
    expect(editorOf('qty').classList.contains('gn-editor-invalid')).toBe(true);
    expect(editorOf('max').classList.contains('gn-editor-invalid')).toBe(false);
    expect(document.activeElement).toBe(editorOf('name'));
    expect(log).toEqual(['start 1', 'invalid name true', 'invalid qty true']);
    await new Promise((r) => requestAnimationFrame(r));
    expect(host.querySelector('.gn-tooltip')?.textContent).toBe('Name is required');
    // the rule compares with the edited max, not the saved one
    editorOf('name').value = 'Ann';
    editorOf('max').value = '10';
    expect(grid.stopRowEdit()).toBe(true);
    expect(grid.getNode(1)!.data).toMatchObject({ qty: 9, max: 10 });
    expect(grid.getNode(1)!.errors?.qty).toBeUndefined();
  });

  it('rowValidator checks the edited row; a _row message shows on the current editor', async () => {
    make({ rowValidator: (r) => (r.name === r.code ? { _row: 'Name equals code' } : undefined) });
    grid.startRowEdit(1, 'qty');
    editorOf('name').value = 'a';
    expect(grid.stopRowEdit()).toBe(false);
    await new Promise((r) => requestAnimationFrame(r));
    expect(document.activeElement).toBe(editorOf('qty'));
    expect(host.querySelector('.gn-tooltip')?.textContent).toBe('Name equals code');
    grid.stopRowEdit(true);
    expect(grid.getNode(1)!.data.name).toBe('Ann');
  });

  it('highlight mode saves the invalid value and marks it', () => {
    make({ validationMode: 'highlight' });
    grid.startRowEdit(1);
    editorOf('qty').value = '9';
    expect(grid.stopRowEdit()).toBe(true);
    expect(grid.getNode(1)!.data.qty).toBe(9);
    expect(grid.getNode(1)!.errors?.qty).toBe('Qty must be <= Max');
    expect(log).toEqual(['start 1', 'invalid qty false', 'stop 1']);
  });

  it('clicking another row saves; when invalid the row stays open', () => {
    make();
    grid.startRowEdit(1);
    editorOf('name').value = '';
    down(cell(2, 'name'));
    expect(grid.isRowEditing).toBe(true);
    expect(grid.getFocusedCell()?.rowIndex).toBe(0);
    editorOf('name').value = 'Ann B';
    down(cell(2, 'name'));
    expect(grid.isRowEditing).toBe(false);
    expect(grid.getNode(1)!.data.name).toBe('Ann B');
    expect(grid.getFocusedCell()?.rowIndex).toBe(2);
  });

  it('clicking a read-only cell of the row keeps it open', () => {
    make();
    // jsdom has no layout: scrolling to a cell further right would drop the id cell
    grid.startRowEdit(1, 'name');
    editorOf('qty').value = '4';
    down(cell(0, 'id'));
    expect(grid.isRowEditing).toBe(true);
    expect(document.activeElement).toBe(editorOf('name'));
    expect(editorOf('qty').value).toBe('4');
  });

  it('sorting saves the row, or cancels it when invalid', () => {
    make();
    grid.startRowEdit(1);
    editorOf('name').value = 'Zoe';
    grid.setSortModel([{ colId: 'name', dir: 'asc' }]);
    expect(grid.isRowEditing).toBe(false);
    expect(grid.getNode(1)!.data.name).toBe('Zoe');
    grid.startRowEdit(2);
    editorOf('name').value = '';
    grid.setSortModel([]);
    expect(grid.isRowEditing).toBe(false);
    expect(grid.getNode(2)!.data.name).toBe('Bob');
  });

  it('starting another row saves the first one', () => {
    make();
    grid.startRowEdit(1);
    editorOf('name').value = 'Ann 2';
    expect(grid.startRowEdit(3)).toBe(true);
    expect(grid.getNode(1)!.data.name).toBe('Ann 2');
    expect(log).toEqual(['start 1', 'stop 1', 'start 3']);
  });

  it('typing a character opens the row with that character', () => {
    make();
    grid.setFocusedCell(0, 'name');
    key(grid.elements.scroller, 'Z');
    expect(grid.isRowEditing).toBe(true);
    expect(editorOf('name').value).toBe('Z');
    expect(editorOf('qty').value).toBe('1');
  });

  it('beforeEdit can leave a cell out; a row without editable cells does not open', () => {
    make();
    grid.on('beforeEdit', (e) => {
      if (e.column.colId === 'max') e.cancel();
    });
    grid.startRowEdit(1);
    expect(editors()).toHaveLength(3);
    grid.stopRowEdit(true);
    grid.setOptions({ editable: false });
    grid.setColumns(columns.map((c) => ({ ...c, editable: false })));
    expect(grid.startRowEdit(1)).toBe(false);
  });

  it('keeps the edited row and its draft while it is scrolled away', () => {
    make({ rowData: Array.from({ length: 300 }, (_, i) => row(i + 1)) });
    grid.startRowEdit(1);
    editorOf('name').value = 'kept';
    grid.elements.scroller.scrollTop = 5000;
    grid.elements.scroller.dispatchEvent(new Event('scroll'));
    grid.scrollToRow(250);
    expect(host.querySelector('.gn-row[data-r="0"]')).not.toBeNull();
    expect(editorOf('name').value).toBe('kept');
    expect(grid.stopRowEdit()).toBe(true);
    expect(grid.getNode(1)!.data.name).toBe('kept');
  });

  it('cell mode is unchanged: Enter opens one editor', () => {
    make({ editType: undefined });
    grid.setFocusedCell(0, 'name');
    key(grid.elements.scroller, 'Enter');
    expect(grid.isRowEditing).toBe(false);
    expect(editors()).toHaveLength(1);
    expect(log).toEqual(['cell start']);
  });
});

describe('rowEditActions', () => {
  const actions = (r: number) =>
    [...host.querySelectorAll<HTMLElement>(`.gn-row[data-r="${r}"] .gn-row-action`)].map(
      (b) => b.dataset.rowAction,
    );
  const press = (r: number, action: string) =>
    down(host.querySelector(`.gn-row[data-r="${r}"] .gn-row-action-${action}`)!);

  it('adds a column with Edit, then Save and Cancel, also in cell mode', () => {
    make({ editType: 'cell', rowEditActions: true });
    const headers = [...host.querySelectorAll<HTMLElement>('.gn-header-leaf')];
    expect(headers.at(-1)!.dataset.colId).toBe('__actions');
    expect(actions(0)).toEqual(['edit']);
    press(0, 'edit');
    expect(grid.isRowEditing).toBe(true);
    expect(actions(0)).toEqual(['save', 'cancel']);
    expect(actions(1)).toEqual(['edit']);
    editorOf('name').value = 'Ann S';
    press(0, 'save');
    expect(grid.isRowEditing).toBe(false);
    expect(grid.getNode(1)!.data.name).toBe('Ann S');
    press(1, 'edit');
    editorOf('name').value = 'nope';
    press(1, 'cancel');
    expect(grid.getNode(2)!.data.name).toBe('Bob');
    expect(actions(1)).toEqual(['edit']);
  });

  it('has no Edit button on read-only rows, and is not exported', () => {
    make(
      {
        rowEditActions: true,
        editable: false,
      },
      columns.map((c) => ({ ...c, editable: false })),
    );
    expect(actions(0)).toEqual([]);
    expect(grid.getCsv()).not.toContain('__actions');
  });
});

function row(id: number): Row {
  return { id, name: `N${id}`, qty: 1, max: 5, done: false, code: 'x' };
}
