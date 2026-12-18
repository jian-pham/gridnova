import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type ColumnDef, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  qty: number;
  tags?: string[] | null;
  note?: string;
  vip?: boolean;
  code?: string;
  internal?: string;
  country?: string;
  port?: string | null;
}

const PORTS: Record<string, string[]> = { VN: ['HPH', 'SGN'], TH: ['BKK'] };

let host: HTMLElement;
let grid: Grid<Row>;

function make(options: Partial<GridOptions<Row>> = {}, extra: ColumnDef<Row>[] = []) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [
      { field: 'name', header: 'Name', required: true },
      { field: 'qty', header: 'Qty', type: 'number' },
      { field: 'note', header: 'Note', editor: 'textarea' },
      { field: 'vip', header: 'VIP', type: 'boolean' },
      ...extra,
    ],
    rowData: [
      { id: 1, name: 'A', qty: 1, note: 'n1', vip: false },
      { id: 2, name: 'B', qty: 2, note: 'n2', vip: true },
    ],
    getRowId: (r) => r.id,
    editable: true,
    ...options,
  });
  return grid;
}

afterEach(() => {
  vi.useRealTimers();
  grid?.destroy();
  host?.remove();
});

const dialog = () => host.querySelector<HTMLDialogElement>('dialog.gn-row-form');
const named = (name: string) => dialog()!.querySelector<HTMLElement>(`[name="${name}"]`)!;
const submit = () =>
  dialog()!
    .querySelector('form')!
    .dispatchEvent(new Event('submit', { cancelable: true }));
const keyOn = (target: Element, key: string) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
const flush = () => new Promise((r) => setTimeout(r, 0));
const row = (id: number) => grid.getRowData().find((r) => r.id === id);

describe("editType: 'form'", () => {
  it('Enter on a cell opens the form on its row, the keyboard in that field', () => {
    make({ editType: 'form' });
    grid.setFocusedCell(1, 'qty');
    keyOn(document.activeElement!, 'Enter');
    expect(dialog()).not.toBeNull();
    expect(grid.isEditing).toBe(false);
    expect(document.activeElement).toBe(named('qty'));
    expect((named('name') as HTMLInputElement).value).toBe('B');
  });

  it('a typed key goes into the field, as into a cell editor', () => {
    make({ editType: 'form' });
    expect(grid.startEditing(0, 0)).toBe(true);
    grid.stopEditing(true);
    dialog()?.querySelector<HTMLButtonElement>('.gn-btn')!.click();
    expect(dialog()).toBeNull();
    grid.setFocusedCell(0, 'name');
    keyOn(document.activeElement!, 'Z');
    expect((named('name') as HTMLInputElement).value).toBe('Z');
  });

  it('opens on a check box cell with Enter, not toggling it', () => {
    make({ editType: 'form' });
    grid.setFocusedCell(0, 'vip');
    keyOn(document.activeElement!, 'Enter');
    expect(dialog()).not.toBeNull();
    expect(row(1)!.vip).toBe(false);
  });

  it('does not open on a read-only cell, and beforeRowForm can refuse', () => {
    make({ editType: 'form' }, [{ field: 'code', header: 'Code', editable: false }]);
    expect(grid.startEditing(0, 4)).toBe(false);
    expect(dialog()).toBeNull();
    grid.on('beforeRowForm', (e) => {
      expect(e.node?.id).toBe('1');
      expect(e.colId).toBe('name');
      e.cancel();
    });
    expect(grid.startEditing(0, 0)).toBe(false);
    expect(dialog()).toBeNull();
  });

  it('the default stays the cell editor', () => {
    make();
    expect(grid.startEditing(0, 0)).toBe(true);
    expect(grid.isEditing).toBe(true);
    expect(dialog()).toBeNull();
  });
});

describe('row form saving', () => {
  it('saves every field as one change and one undo step; rowFormSaved fires', async () => {
    make();
    const saved = vi.fn();
    grid.on('rowFormSaved', saved);
    const done = grid.openRowForm(1);
    (named('name') as HTMLInputElement).value = 'Z';
    (named('qty') as HTMLInputElement).value = '9';
    submit();
    expect(await done).toMatchObject({ name: 'Z', qty: 9 });
    expect(saved).toHaveBeenCalledWith(
      expect.objectContaining({ isNew: false, row: expect.objectContaining({ name: 'Z' }) }),
    );
    grid.undo();
    expect(row(1)).toMatchObject({ name: 'A', qty: 1 });
    expect(grid.canUndo).toBe(false);
  });

  it('adds a row as one undo step', async () => {
    make();
    const saved = vi.fn();
    grid.on('rowFormSaved', saved);
    const done = grid.openRowForm(null, { initial: { id: 9 } });
    (named('name') as HTMLInputElement).value = 'New';
    submit();
    expect(await done).toMatchObject({ id: 9, name: 'New' });
    expect(saved.mock.calls[0][0].isNew).toBe(true);
    expect(grid.getChanges().added).toHaveLength(1);
    grid.undo();
    expect(grid.getChanges().added).toHaveLength(0);
  });

  it('cancel discards what was typed', async () => {
    make();
    const done = grid.openRowForm(1);
    (named('name') as HTMLInputElement).value = 'Z';
    dialog()!.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(await done).toBeNull();
    expect(row(1)!.name).toBe('A');
    expect(grid.hasChanges()).toBe(false);
  });

  it('a form opened over another resolves the first with null', async () => {
    make();
    const first = grid.openRowForm(1);
    const second = grid.openRowForm(2);
    expect(await first).toBeNull();
    expect(host.querySelectorAll('dialog')).toHaveLength(1);
    submit();
    expect(await second).toMatchObject({ id: 2 });
  });

  it('resolves null when beforeRowsAdd refuses the new row', async () => {
    make();
    grid.on('beforeRowsAdd', (e) => e.cancel());
    const done = grid.openRowForm(null, { initial: { id: 9, name: 'x' } });
    submit();
    expect(await done).toBeNull();
    expect(dialog()).toBeNull();
  });

  it('links each message to its field', async () => {
    make();
    void grid.openRowForm(1);
    (named('name') as HTMLInputElement).value = '';
    submit();
    const input = named('name');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const error = document.getElementById(input.getAttribute('aria-describedby')!)!;
    expect(error.textContent).toMatch(/required/);
  });
});

describe("the columns' own editors", () => {
  it('puts the textarea, a multi-select and a factory editor in the form', async () => {
    const factory = vi.fn((p) => {
      const el = document.createElement('input');
      el.className = 'my-editor';
      el.value = String(p.value ?? '');
      return { el, getValue: () => el.value.toUpperCase(), focus: () => el.focus() };
    });
    make({}, [
      {
        field: 'tags',
        header: 'Tags',
        editor: 'multiselect',
        options: ['red', 'green', 'blue'],
      },
      { field: 'code', header: 'Code', editor: factory },
    ]);
    const done = grid.openRowForm(1);
    const d = dialog()!;
    expect(d.querySelector('.gn-field-editor .gn-editor-textarea')).not.toBeNull();
    expect(d.querySelector('.gn-field-editor .gn-editor-multiselect')).not.toBeNull();
    // the editor's own params: the draft as the row
    expect(factory.mock.calls[0][0].row).toMatchObject({ id: 1, name: 'A' });
    // labelled by the field's title
    const group = d.querySelector('.gn-field-own')!;
    expect(group.getAttribute('role')).toBe('group');
    expect(document.getElementById(group.getAttribute('aria-labelledby')!)!.textContent).toBe(
      'Note',
    );
    d.querySelector<HTMLTextAreaElement>('.gn-editor-textarea')!.value = 'line 1\nline 2';
    d.querySelector<HTMLInputElement>('.my-editor')!.value = 'abc';
    submit();
    expect(await done).toMatchObject({ note: 'line 1\nline 2', code: 'ABC' });
    // one write of the three cells, one undo step
    grid.undo();
    expect(row(1)).toMatchObject({ note: 'n1' });
    expect(row(1)!.code).toBeUndefined();
  });

  it("puts the editor's pop-ups in the dialog, above the backdrop", () => {
    make({}, [{ field: 'tags', header: 'Tags', editor: 'multiselect', options: ['red', 'green'] }]);
    void grid.openRowForm(1, { focus: 'tags' });
    const ms = dialog()!.querySelector('.gn-editor-multiselect input') as HTMLInputElement;
    ms.focus();
    ms.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    const list = document.querySelector('[role="listbox"]');
    expect(list).not.toBeNull();
    expect(dialog()!.contains(list)).toBe(true);
  });

  it('builds an editor again when its list follows another field', async () => {
    make({}, [
      { field: 'country', header: 'Country', type: 'select', options: ['VN', 'TH'] },
      {
        field: 'port',
        header: 'Port',
        editor: 'multiselect',
        options: (row) => PORTS[row.country ?? ''] ?? [],
      },
    ]);
    const done = grid.openRowForm(null, { initial: { id: 5, name: 'n', country: 'VN' } });
    const first = dialog()!.querySelector('.gn-editor-multiselect');
    // the country select follows the form: pick TH through its own control
    const sel = dialog()!.querySelector<HTMLElement>('[data-name="country"]')!;
    sel.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await flush();
    const second = dialog()!.querySelector('.gn-editor-multiselect');
    expect(second).not.toBe(first);
    submit();
    expect(await done).toMatchObject({ country: 'TH' });
  });

  it('keeps the form’s own fields for columns without an editor', () => {
    make();
    void grid.openRowForm(1);
    expect(named('name').classList.contains('gn-input')).toBe(true);
    expect(named('qty').classList.contains('gn-input-number')).toBe(true);
    expect(dialog()!.querySelectorAll('.gn-field-editor')).toHaveLength(1); // the textarea
  });
});

describe('row form async checks', () => {
  it('waits for the answer before closing, shows a refusal and keeps the form', async () => {
    let answer: (v: true | string) => void = () => {};
    const check = vi.fn(
      () =>
        new Promise<true | string>((r) => {
          answer = r;
        }),
    );
    make({}, [{ field: 'code', header: 'Code', asyncValidator: check }]);
    const done = grid.openRowForm(1);
    (named('code') as HTMLInputElement).value = 'X1';
    submit();
    expect(check).toHaveBeenCalledTimes(1);
    const form = dialog()!.querySelector('form')!;
    expect(form.getAttribute('aria-busy')).toBe('true');
    expect(dialog()!.querySelector('[role="status"]')!.textContent).toBe('Checking…');
    submit(); // a second press while waiting does not ask again
    expect(check).toHaveBeenCalledTimes(1);
    answer('X1 is taken');
    await flush();
    expect(dialog()).not.toBeNull();
    expect(form.hasAttribute('aria-busy')).toBe(false);
    expect(named('code').getAttribute('aria-invalid')).toBe('true');
    expect(dialog()!.textContent).toContain('X1 is taken');
    // the same value again: the answer is known, no new question
    submit();
    expect(check).toHaveBeenCalledTimes(1);
    expect(row(1)!.code).toBeUndefined();

    (named('code') as HTMLInputElement).value = 'Y1';
    submit();
    expect(check).toHaveBeenCalledTimes(2);
    answer(true);
    expect(await done).toMatchObject({ code: 'Y1' });
    // the grid takes the form's answer: it does not ask the server again
    await flush();
    expect(check).toHaveBeenCalledTimes(2);
    expect(grid.isValidating).toBe(false);
    expect(row(1)!.code).toBe('Y1');
  });

  it('a failed check refuses the row, and closing the form aborts the check', async () => {
    let signal: AbortSignal | undefined;
    make({}, [
      {
        field: 'code',
        header: 'Code',
        asyncValidator: (_v, _r, ctx) => {
          signal = ctx.signal;
          return new Promise(() => {});
        },
      },
    ]);
    const done = grid.openRowForm(1);
    (named('code') as HTMLInputElement).value = 'Q';
    submit();
    dialog()!.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(await done).toBeNull();
    expect(signal?.aborted).toBe(true);
  });

  it('times out like a cell check', async () => {
    vi.useFakeTimers();
    make({ asyncValidationTimeout: 100 }, [
      { field: 'code', header: 'Code', asyncValidator: () => new Promise(() => {}) },
    ]);
    void grid.openRowForm(1);
    (named('code') as HTMLInputElement).value = 'Q';
    submit();
    await vi.advanceTimersByTimeAsync(150);
    expect(dialog()!.textContent).toContain('took too long');
  });
});
