import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type ColumnDef, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  code?: string | null;
  qty?: number | string | null;
  start?: string | null;
  end?: string | null;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(columns: ColumnDef<Row>[], extra: Partial<GridOptions<Row>> = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns,
    rowData: [{ id: 1, code: 'ABC', qty: 5, start: '2026-01-10', end: '2026-01-20' }],
    getRowId: (r) => r.id,
    editable: true,
    ...extra,
  });
}

/** The message `validateRow` gives for one column after merging `patch` into row 1. */
function check(colId: string, patch: Partial<Row>): string | undefined {
  return grid.validateRow({ ...grid.getRowData()[0], ...patch })[colId];
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

describe('column rules', () => {
  it('checks a range made of several rules, first failure wins', () => {
    make([
      {
        field: 'qty',
        header: 'Qty',
        type: 'number',
        required: true,
        rules: [
          { type: 'min', value: 3, exclusive: true },
          { type: 'max', value: 10 },
        ],
      },
    ]);
    expect(check('qty', { qty: null })).toBe('Qty is required');
    expect(check('qty', { qty: 3 })).toBe('Qty must be greater than 3');
    expect(check('qty', { qty: 4 })).toBeUndefined();
    expect(check('qty', { qty: 10 })).toBeUndefined();
    expect(check('qty', { qty: 11 })).toBe('Qty must be at most 10');
  });

  it('uses the inclusive and exclusive texts', () => {
    make([
      {
        field: 'qty',
        header: 'Qty',
        type: 'number',
        rules: [
          { type: 'min', value: 1 },
          { type: 'max', value: 9, exclusive: true },
        ],
      },
    ]);
    expect(check('qty', { qty: 0 })).toBe('Qty must be at least 1');
    expect(check('qty', { qty: 9 })).toBe('Qty must be less than 9');
  });

  it('skips the rules on a blank optional cell', () => {
    make([{ field: 'qty', type: 'number', rules: [{ type: 'min', value: 3 }] }]);
    expect(check('qty', { qty: null })).toBeUndefined();
    expect(check('qty', { qty: '' })).toBeUndefined();
  });

  it('fails a value that cannot be read as the column type', () => {
    make([{ field: 'qty', header: 'Qty', type: 'number', rules: [{ type: 'min', value: 3 }] }]);
    expect(check('qty', { qty: 'abc' })).toBe('Qty must be at least 3');
    expect(check('qty', { qty: '1,234' })).toBeUndefined();
  });

  it('compares dates', () => {
    make([
      {
        field: 'start',
        header: 'Start',
        type: 'date',
        rules: [{ type: 'min', value: new Date(2026, 0, 1) }],
      },
    ]);
    expect(check('start', { start: '2025-12-31' })).toBe('Start must be at least 2026-01-01');
    expect(check('start', { start: '2026-01-01' })).toBeUndefined();
  });

  it('checks text length and pattern', () => {
    make([
      {
        field: 'code',
        header: 'Code',
        rules: [
          { type: 'minLength', value: 2 },
          { type: 'maxLength', value: 4 },
          { type: 'pattern', value: /^[A-Z]+$/g, message: '{column} takes capital letters only' },
        ],
      },
    ]);
    expect(check('code', { code: 'A' })).toBe('Code must have at least 2 characters');
    expect(check('code', { code: 'ABCDE' })).toBe('Code must have at most 4 characters');
    expect(check('code', { code: 'ab' })).toBe('Code takes capital letters only');
    // a /g expression must not remember where the last match ended
    expect(check('code', { code: 'AB' })).toBeUndefined();
    expect(check('code', { code: 'AB' })).toBeUndefined();
  });

  it('compares with another column, skipping a blank one', () => {
    make([
      { field: 'start', header: 'Start', type: 'date' },
      {
        field: 'end',
        header: 'End',
        type: 'date',
        rules: [{ type: 'compare', column: 'start', op: '>=' }],
      },
    ]);
    expect(check('end', { end: '2026-01-05' })).toBe('End must be >= Start');
    expect(check('end', { end: '2026-01-10' })).toBeUndefined();
    expect(check('end', { start: null, end: '2000-01-01' })).toBeUndefined();
  });

  it('runs custom rules and fills placeholders in messages', () => {
    make([
      {
        field: 'qty',
        header: 'Qty',
        type: 'number',
        rules: [
          { type: 'max', value: 100, message: '{column}: {value} at most' },
          { type: 'custom', fn: (v: number) => v % 2 === 0, message: '{column} must be even' },
        ],
      },
    ]);
    expect(check('qty', { qty: 101 })).toBe('Qty: 100 at most');
    expect(check('qty', { qty: 7 })).toBe('Qty must be even');
    expect(check('qty', { qty: 8 })).toBeUndefined();
  });

  it('runs before validator, which still runs on blanks as before', () => {
    const seen: unknown[] = [];
    make([
      {
        field: 'qty',
        header: 'Qty',
        type: 'number',
        rules: [{ type: 'min', value: 3 }],
        validator: (v) => {
          seen.push(v);
          return v === 4 ? 'Not 4' : true;
        },
      },
    ]);
    expect(check('qty', { qty: 1 })).toBe('Qty must be at least 3');
    expect(check('qty', { qty: 4 })).toBe('Not 4');
    expect(check('qty', { qty: null })).toBeUndefined();
    expect(seen).toEqual([4, null]);
  });

  it('takes its default texts from localeText', () => {
    make([{ field: 'qty', header: 'SL', type: 'number', rules: [{ type: 'min', value: 3 }] }], {
      localeText: { ruleMin: '{column} phải từ {value} trở lên' },
    });
    expect(check('qty', { qty: 1 })).toBe('SL phải từ 3 trở lên');
  });

  it('keeps the editor open on a value that breaks a rule', () => {
    make([{ field: 'qty', header: 'Qty', type: 'number', rules: [{ type: 'max', value: 10 }] }]);
    grid.setFocusedCell(0, 'qty');
    grid.startEditing();
    const input = host.querySelector<HTMLInputElement>('.gn-editor')!;
    input.value = '11';
    expect(grid.stopEditing()).toBe(false);
    expect(input.title).toBe('Qty must be at most 10');
    input.value = '10';
    expect(grid.stopEditing()).toBe(true);
    expect(grid.getValue(1, 'qty')).toBe(10);
  });

  it('blocks save() and marks the cell', async () => {
    make([{ field: 'qty', header: 'Qty', type: 'number', rules: [{ type: 'max', value: 10 }] }]);
    grid.setValue(1, 'qty', 50);
    const result = await grid.save(() => undefined);
    expect(result).toMatchObject({ ok: false, reason: 'invalid' });
    expect(result.errors).toEqual([
      { rowId: '1', colId: 'qty', message: 'Qty must be at most 10' },
    ]);
  });
});
