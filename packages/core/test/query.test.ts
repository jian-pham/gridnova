import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createGrid,
  type AskResult,
  type Grid,
  type GridOptions,
  type GridQuery,
  type QueryAssistant,
  type QueryContext,
} from '../src';

interface Row {
  id: number;
  customer: string;
  city: string;
  qty: number;
}

const rows: Row[] = [
  { id: 1, customer: 'An', city: 'HN', qty: 5 },
  { id: 2, customer: 'Binh', city: 'HCM', qty: 12 },
  { id: 3, customer: 'Chi', city: 'HN', qty: 30 },
  { id: 4, customer: 'Dung', city: 'DN', qty: 8 },
];

let host: HTMLElement;
let grid: Grid<Row>;

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [
      { field: 'customer', header: 'Customer' },
      {
        field: 'city',
        header: 'City',
        type: 'select',
        options: [
          { value: 'HN', label: 'Hanoi' },
          { value: 'HCM', label: 'Ho Chi Minh City' },
          { value: 'DN', label: 'Da Nang' },
        ],
      },
      { field: 'qty', header: 'Quantity', type: 'number', aggregate: 'sum' },
      { colId: 'secret', header: 'Secret', valueGetter: () => 'x', filter: false, sortable: false },
    ],
    rowData: rows.map((r) => ({ ...r })),
    getRowId: (r) => r.id,
    ...options,
  });
  return grid;
}

const shown = (g: Grid<Row>) => g.getDisplayedRows().map((r) => r.customer);

describe('grid.ask', () => {
  it('gives the assistant the columns and the view, and applies its answer', async () => {
    let seen: QueryContext | undefined;
    const assistant = vi.fn<QueryAssistant>((question, context) => {
      seen = context;
      expect(question).toBe('big orders in Hanoi, largest first');
      return {
        filter: { qty: { op: 'gt', value: 6 }, city: { op: 'in', values: ['Hanoi', 'DN'] } },
        sort: [{ colId: 'qty', dir: 'desc' }],
        message: 'Orders over 6 in Hanoi',
      };
    });
    make({ queryAssistant: assistant });
    grid.setSortModel([{ colId: 'customer', dir: 'desc' }]);
    const events: Array<AskResult & { origin: string }> = [];
    grid.on('queryAnswered', (e) => events.push(e));

    const result = await grid.ask('big orders in Hanoi, largest first');

    expect(result.applied).toBe(true);
    expect(result.errors).toEqual([]);
    // the label "Hanoi" became the option value "HN"
    expect(grid.getFilterModel()).toEqual({
      qty: { op: 'gt', value: 6 },
      city: { op: 'in', values: ['HN', 'DN'] },
    });
    expect(grid.getSortModel()).toEqual([{ colId: 'qty', dir: 'desc' }]);
    expect(shown(grid)).toEqual(['Chi', 'Dung']);
    expect(events).toHaveLength(1);
    expect(events[0].origin).toBe('api');
    expect(events[0].query?.message).toBe('Orders over 6 in Hanoi');

    const ctx = seen!;
    expect(ctx.columns.map((c) => c.colId)).toEqual(['customer', 'city', 'qty', 'secret']);
    expect(ctx.columns[1]).toMatchObject({
      header: 'City',
      type: 'select',
      options: [
        { value: 'HN', label: 'Hanoi' },
        { value: 'HCM', label: 'Ho Chi Minh City' },
        { value: 'DN', label: 'Da Nang' },
      ],
    });
    expect(ctx.columns[3]).toMatchObject({ sortable: false, filterable: false });
    expect(ctx.current.sort).toEqual([{ colId: 'customer', dir: 'desc' }]);
    expect(ctx.current.pivot).toBeNull();
    expect(ctx.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(ctx.signal.aborted).toBe(false);
  });

  it('is one undo step, and redo shows the answer again', async () => {
    make({
      queryAssistant: () => ({
        quickFilter: 'n',
        groupBy: ['city'],
        sort: [{ colId: 'customer', dir: 'asc' }],
      }),
    });
    grid.setColumnFilter('qty', { op: 'lt', value: 20 });
    const before = grid.getQuery();
    await grid.ask('group by city');
    expect(grid.getGroupBy()).toEqual(['city']);
    expect(grid.getQuery().quickFilter).toBe('n');
    expect(grid.canUndo).toBe(true);

    grid.undo();
    expect(grid.getQuery()).toEqual(before);
    expect(grid.getGroupBy()).toEqual([]);
    expect(grid.getFilterModel()).toEqual({ qty: { op: 'lt', value: 20 } });

    grid.redo();
    expect(grid.getGroupBy()).toEqual(['city']);
    expect(grid.getSortModel()).toEqual([{ colId: 'customer', dir: 'asc' }]);
  });

  it('undo goes back in order with cell edits', async () => {
    make({ queryAssistant: () => ({ sort: [{ colId: 'qty', dir: 'asc' }] }), editable: true });
    grid.setValue(1, 'qty', 50);
    await grid.ask('sort by quantity');
    grid.undo(); // the sort
    expect(grid.getSortModel()).toEqual([]);
    expect(grid.getRowData().find((r) => r.id === 1)!.qty).toBe(50);
    grid.undo(); // the edit
    expect(grid.getRowData().find((r) => r.id === 1)!.qty).toBe(5);
  });

  it('rejects the whole answer when a column or operator is unknown', async () => {
    const answer: GridQuery = {
      sort: [{ colId: 'qty', dir: 'asc' }],
      filter: { price: { op: 'gt', value: 1 } },
      advancedFilter: { op: 'and', conditions: [{ colId: 'qty', op: 'bigger' as never }] },
      groupBy: ['region'],
    };
    make({ queryAssistant: () => answer });
    const result = await grid.ask('nonsense');
    expect(result.applied).toBe(false);
    expect(result.errors).toEqual([
      'unknown column "price"',
      'unknown operator "bigger"',
      'unknown column "region"',
    ]);
    expect(grid.getSortModel()).toEqual([]);
    expect(grid.canUndo).toBe(false);
  });

  it('rejects sorting or filtering what the columns do not allow, and unknown parts', async () => {
    make();
    expect(grid.applyQuery({ sort: [{ colId: 'secret', dir: 'asc' }] })).toEqual([
      '"Secret" cannot be sorted or filtered',
    ]);
    expect(grid.applyQuery({ filter: { secret: { op: 'equals', value: 'x' } } })).toEqual([
      '"Secret" cannot be sorted or filtered',
    ]);
    expect(grid.applyQuery({ columns: ['qty'] } as GridQuery)).toEqual(['"columns" is not valid']);
    expect(grid.applyQuery({ sort: [{ colId: 'qty', dir: 'up' as never }] })).toEqual([
      '"sort" is not valid',
    ]);
    expect(grid.applyQuery(null as never)).toEqual(['"query" is not valid']);
  });

  it('takes fields for column ids, and applies the advanced filter and pivot', async () => {
    make();
    expect(
      grid.applyQuery({
        advancedFilter: {
          op: 'or',
          conditions: [
            { colId: 'city', op: 'equals', value: 'DN' },
            { op: 'and', conditions: [{ colId: 'qty', op: 'gte', value: 30 }] },
          ],
        },
      }),
    ).toEqual([]);
    expect(shown(grid)).toEqual(['Chi', 'Dung']);
    expect(grid.getAdvancedFilter()!.conditions[0]).toEqual({
      colId: 'city',
      op: 'equals',
      value: 'Da Nang',
    });

    expect(grid.applyQuery({ pivot: { rows: ['city'], values: ['qty'] } })).toEqual([]);
    expect(grid.getPivot()).toMatchObject({ rows: ['city'], values: ['qty'] });
    expect(grid.getQuery().advancedFilter).not.toBeNull();
    grid.undo();
    expect(grid.getPivot()).toBeNull();
    expect(shown(grid)).toEqual(['Chi', 'Dung']);
  });

  it('reports a failing assistant and a missing one', async () => {
    make({
      queryAssistant: () => {
        throw new Error('quota exceeded');
      },
    });
    expect(await grid.ask('x')).toEqual({
      question: 'x',
      applied: false,
      errors: ['quota exceeded'],
    });
    grid.destroy();
    make();
    expect((await grid.ask('x')).errors).toEqual(['No queryAssistant is set.']);
  });

  it('drops the answer to an older question when a newer one is asked', async () => {
    const pending: Array<(q: GridQuery) => void> = [];
    const signals: AbortSignal[] = [];
    make({
      queryAssistant: (_q, ctx) => {
        signals.push(ctx.signal);
        return new Promise<GridQuery>((resolve) => pending.push(resolve));
      },
    });
    const first = grid.ask('first');
    const second = grid.ask('second');
    expect(signals[0].aborted).toBe(true);
    pending[1]({ sort: [{ colId: 'qty', dir: 'desc' }] });
    pending[0]({ sort: [{ colId: 'qty', dir: 'asc' }] });
    expect((await second).applied).toBe(true);
    const old = await first;
    expect(old.applied).toBe(false);
    expect(old.errors).toEqual(['Cancelled.']);
    expect(grid.getSortModel()).toEqual([{ colId: 'qty', dir: 'desc' }]);
  });
});

describe('question input', () => {
  const bar = () => host.querySelector<HTMLFormElement>('.gn-ask');
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('is not there without queryAssistant', () => {
    make();
    expect(bar()).toBeNull();
    expect(host.querySelector('.gn-statusbar')!.hasAttribute('hidden')).toBe(true);
  });

  it('sits in the status bar, asks on submit, shows the answer and undoes it', async () => {
    const assistant = vi.fn<QueryAssistant>(() => ({
      sort: [{ colId: 'qty', dir: 'desc' }],
      message: 'Largest first',
    }));
    make({ queryAssistant: assistant, localeText: { askButton: 'Hỏi' } });
    const form = bar()!;
    expect(form.hidden).toBe(false);
    expect(form.parentElement!.classList.contains('gn-statusbar')).toBe(true);
    expect(host.querySelector('.gn-statusbar')!.hasAttribute('hidden')).toBe(false);
    const input = form.querySelector<HTMLInputElement>('.gn-ask-input')!;
    expect(input.placeholder).toBe('Ask about the data…');
    expect(form.querySelector('.gn-ask-button')!.textContent).toBe('Hỏi');
    const undo = form.querySelector<HTMLButtonElement>('.gn-ask-undo')!;
    expect(undo.hidden).toBe(true);

    const origins: string[] = [];
    grid.on('queryAnswered', (e) => origins.push(e.origin));
    input.value = '  largest first ';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(form.getAttribute('aria-busy')).toBe('true');
    await flush();
    expect(assistant).toHaveBeenCalledWith('largest first', expect.anything());
    expect(grid.getSortModel()).toEqual([{ colId: 'qty', dir: 'desc' }]);
    expect(form.querySelector('.gn-ask-status')!.textContent).toBe('Largest first');
    expect(origins).toEqual(['user']);
    expect(undo.hidden).toBe(false);

    undo.click();
    expect(grid.getSortModel()).toEqual([]);
    expect(undo.hidden).toBe(true);
  });

  it('shows why an answer was rejected, and keeps keys away from the grid', async () => {
    make({ queryAssistant: () => ({ groupBy: ['nope'] }) });
    const form = bar()!;
    const input = form.querySelector<HTMLInputElement>('.gn-ask-input')!;
    const onRoot = vi.fn();
    host.addEventListener('keydown', onRoot);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(onRoot).not.toHaveBeenCalled();
    input.value = 'group';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    const status = form.querySelector('.gn-ask-status')!;
    expect(status.textContent).toBe('Could not apply the answer: unknown column "nope"');
    expect(status.classList.contains('gn-ask-error')).toBe(true);
  });

  it('can be left out with queryBar: false', () => {
    make({ queryAssistant: () => ({}), queryBar: false });
    expect(bar()).toBeNull();
  });
});
