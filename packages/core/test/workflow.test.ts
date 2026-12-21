import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions, type SavePayload } from '../src';

interface Row {
  id: number;
  name: string;
  qty: number | null;
  min?: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(extra: Partial<GridOptions<Row>> = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [
      { field: 'name', header: 'Name', required: true },
      {
        field: 'qty',
        header: 'Qty',
        type: 'number',
        validator: (v: number) => (v < 0 ? 'Must be ≥ 0' : true),
      },
    ],
    rowData: [
      { id: 1, name: 'Ann', qty: 2 },
      { id: 2, name: 'Bob', qty: 5 },
    ],
    getRowId: (r) => r.id,
    editable: true,
    ...extra,
  });
}

beforeEach(() => make());
afterEach(() => {
  grid.destroy();
  host.remove();
});

describe('save()', () => {
  it('sends changes, writes back server values and commits', async () => {
    grid.setValue(1, 'name', 'Anna');
    grid.addRows([{ id: -1, name: 'New', qty: 1 }], { index: -1 });
    const handler = vi.fn(async (_payload: SavePayload<Row>) => ({
      updates: [{ rowId: -1, values: { id: 99 } }],
    }));
    const result = await grid.save(handler);
    expect(result).toMatchObject({ ok: true, saved: 2 });
    expect(handler.mock.calls[0][0].rows.map((r) => r._status)).toEqual(['U', 'I']);
    expect(grid.hasChanges()).toBe(false);
    expect(grid.getRowData().map((r) => r.id)).toEqual([1, 2, 99]);
  });

  it('does not call the handler when rows are invalid', async () => {
    grid.setValue(2, 'qty', -3);
    const handler = vi.fn();
    const result = await grid.save(handler);
    expect(result.reason).toBe('invalid');
    expect(handler).not.toHaveBeenCalled();
    expect(grid.hasChanges()).toBe(true);
  });

  it('keeps changes and marks rows on server errors', async () => {
    grid.setValue(1, 'name', 'Dup');
    const result = await grid.save(() => ({
      errors: [{ rowId: 1, colId: 'name', message: 'Name taken' }],
    }));
    expect(result).toMatchObject({ ok: false, reason: 'server' });
    expect(grid.hasChanges()).toBe(true);
    expect(grid.getNode(1)?.errors?.name).toBe('Name taken');
  });

  it('reports exceptions and keeps changes', async () => {
    grid.setValue(1, 'name', 'X');
    const result = await grid.save(() => Promise.reject(new Error('offline')));
    expect(result.reason).toBe('exception');
    expect(grid.hasChanges()).toBe(true);
    expect(grid.isSaving).toBe(false);
  });

  it('uses the onSave option by default', async () => {
    grid.destroy();
    host.remove();
    const onSave = vi.fn();
    make({ onSave });
    grid.setValue(2, 'qty', 9);
    expect((await grid.save()).ok).toBe(true);
    expect(onSave).toHaveBeenCalledOnce();
  });
});

describe('validation', () => {
  it('validates a row object from an external form, with rowValidator', () => {
    grid.destroy();
    host.remove();
    make({
      rowValidator: (r) =>
        r.qty !== null && r.min !== undefined && r.qty < r.min
          ? { qty: 'Below minimum' }
          : undefined,
    });
    expect(grid.validateRow({ id: 0, name: '', qty: -1 })).toEqual({
      name: 'Name is required',
      qty: 'Must be ≥ 0',
    });
    expect(grid.validateRow({ id: 0, name: 'a', qty: 1, min: 5 })).toEqual({
      qty: 'Below minimum',
    });
    expect(grid.validateRow({ id: 0, name: 'a', qty: 1 })).toEqual({});
  });

  it('uses localeText', () => {
    grid.destroy();
    host.remove();
    make({ localeText: { required: '{column} là bắt buộc', noRows: 'Không có dữ liệu' } });
    expect(grid.validateRow({ id: 0, name: '', qty: 1 }).name).toBe('Name là bắt buộc');
    grid.setRowData([]);
    expect(host.querySelector('.gn-overlay')?.textContent).toBe('Không có dữ liệu');
  });
});

describe('row form', () => {
  it('edits a row as one undoable change', async () => {
    const done = grid.openRowForm(2);
    const dialog = host.querySelector('dialog')!;
    const name = dialog.querySelector<HTMLInputElement>('[name="name"]')!;
    const qty = dialog.querySelector<HTMLInputElement>('[name="qty"]')!;
    expect(name.value).toBe('Bob');
    name.value = 'Bobby';
    qty.value = '7';
    dialog.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(await done).toMatchObject({ name: 'Bobby', qty: 7 });
    expect(grid.getSaveData()).toHaveLength(1);
    grid.undo();
    expect(grid.getValue(2, 'name')).toBe('Bob');
    expect(grid.getValue(2, 'qty')).toBe(5);
  });

  it('shows errors and stays open until valid; adds a new row', async () => {
    const done = grid.openRowForm(null, { initial: { id: 3 } });
    const dialog = host.querySelector('dialog')!;
    const form = dialog.querySelector('form')!;
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(dialog.querySelector('.gn-field-error')?.textContent).toBe('Name is required');
    expect(host.querySelector('dialog')).not.toBeNull();
    dialog.querySelector<HTMLInputElement>('[name="name"]')!.value = 'Cid';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(await done).toMatchObject({ id: 3, name: 'Cid' });
    expect(grid.getChanges().added).toHaveLength(1);
    expect(host.querySelector('dialog')).toBeNull();
  });

  it('resolves null on cancel', async () => {
    const done = grid.openRowForm(1);
    host.querySelector<HTMLButtonElement>('dialog .gn-btn:not(.gn-btn-primary)')!.click();
    expect(await done).toBeNull();
    expect(grid.hasChanges()).toBe(false);
  });
});

describe('delete with confirmation', () => {
  it('asks before deleting', async () => {
    grid.destroy();
    host.remove();
    const confirmDelete = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    make({ confirmDelete });
    expect(await grid.confirmDeleteRows([1])).toEqual([]);
    expect((await grid.confirmDeleteRows([1])).map((n) => n.id)).toEqual(['1']);
    expect(confirmDelete).toHaveBeenLastCalledWith([expect.objectContaining({ id: 1 })]);
    expect(grid.getChanges().deleted).toHaveLength(1);
  });
});

describe('extension points', () => {
  it('runs plugins with access to the API and cleans them up', () => {
    grid.destroy();
    host.remove();
    const cleanup = vi.fn();
    make({
      plugins: [
        {
          name: 'negatives',
          init(api) {
            api.addHook('cell', (cell, p) => {
              if (typeof p.value === 'number' && p.value > 3) cell.classList.add('big');
            });
            return cleanup;
          },
        },
      ],
    });
    expect(host.querySelectorAll('.gn-cell.big')).toHaveLength(1);
    grid.destroy();
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it('resolves named renderers, aggregates and presets', () => {
    grid
      .registerRenderer('upper', (p) => String(p.value).toUpperCase())
      .registerAggregate('double', (values: number[]) =>
        values.reduce((s: number, v: number) => s + v * 2, 0),
      )
      .registerPreset('qty', { type: 'number', aggregate: 'double' });
    grid.setColumns([
      { field: 'name', header: 'Name', renderer: 'upper' },
      { field: 'qty', header: 'Qty', preset: 'qty' },
    ]);
    const names = [...host.querySelectorAll('.gn-body .gn-cell[data-c="0"]')].map(
      (c) => c.textContent,
    );
    expect(names).toEqual(['ANN', 'BOB']);
    expect(host.querySelector('.gn-footer')?.textContent).toContain('14');
  });

  it('uses a registered editor by name', () => {
    grid.registerEditor('upper', (p) => {
      const el = document.createElement('input');
      el.className = 'gn-editor my-editor';
      el.value = String(p.value ?? '');
      return { el, focus: () => el.focus(), getValue: () => el.value.toUpperCase() };
    });
    grid.setColumns([{ field: 'name', header: 'Name', editor: 'upper' }]);
    grid.startEditing(0, 0);
    const input = host.querySelector<HTMLInputElement>('.my-editor')!;
    input.value = 'zed';
    grid.stopEditing();
    expect(grid.getValue(1, 'name')).toBe('ZED');
  });

  it('emits context menu events', () => {
    const onMenu = vi.fn();
    grid.on('cellContextMenu', onMenu);
    host
      .querySelector('.gn-body .gn-cell')!
      .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    expect(onMenu).toHaveBeenCalledWith(expect.objectContaining({ value: 'Ann' }));
  });
});
