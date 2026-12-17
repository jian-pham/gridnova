import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  agentToolsAs,
  createGrid,
  type AiFillRequest,
  type ColumnDef,
  type Grid,
  type GridOptions,
  type SmartPasteContext,
} from '../src';

interface Row {
  id: number;
  name: string;
  city: string;
  qty: number;
  summary?: string;
}

const rows = (): Row[] => [
  { id: 1, name: 'An', city: 'HN', qty: 5 },
  { id: 2, name: 'Binh', city: 'HCM', qty: 12 },
  { id: 3, name: 'Chi', city: 'HN', qty: 30, summary: 'kept' },
];

let host: HTMLElement;
let grid: Grid<Row>;

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

function make(options: Partial<GridOptions<Row>> = {}, extra: ColumnDef<Row>[] = []): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [
      { field: 'name', header: 'Name', editable: true },
      { field: 'city', header: 'City', editable: true },
      { field: 'qty', header: 'Quantity', type: 'number', editable: true },
      ...extra,
    ],
    rowData: rows(),
    getRowId: (r) => r.id,
    ...options,
  });
  return grid;
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('AI column', () => {
  const summary = (fill: (r: AiFillRequest<Row>) => unknown, more = {}): ColumnDef<Row> => ({
    field: 'summary',
    header: 'Summary',
    ai: { fill: fill as never, prompt: 'Sum it up', ...more },
  });

  it('fills the rows without a value, in one batch, and keeps the ones that have one', async () => {
    const fill = vi.fn((r: AiFillRequest<Row>) => r.rows.map((x) => `about ${x.data.name}`));
    make({}, [summary(fill)]);
    await flush();
    expect(fill).toHaveBeenCalledTimes(1);
    const req = fill.mock.calls[0][0];
    expect(req.rows.map((r) => r.id)).toEqual(['1', '2']);
    expect(req.prompt).toBe('Sum it up');
    expect(req.header).toBe('Summary');
    expect(req.columns.map((c) => c.colId)).toContain('qty');
    expect(grid.getRowData().map((r) => r.summary)).toEqual(['about An', 'about Binh', 'kept']);
  });

  it('shows rows on their way as loading, and a failed row with its message', async () => {
    let answer!: (v: unknown) => void;
    make({}, [summary(() => new Promise((r) => (answer = r)))]);
    await flush();
    const loading = host.querySelectorAll('.gn-cell-ai-loading');
    expect(loading.length).toBe(2);
    expect(loading[0].getAttribute('aria-busy')).toBe('true');
    expect(loading[0].querySelector('.gn-ai-skeleton')?.getAttribute('aria-label')).toBe(
      'Filling…',
    );
    answer({ 1: 'ok', 2: new Error('quota') });
    await flush();
    expect(host.querySelectorAll('.gn-cell-ai-loading').length).toBe(0);
    const failed = host.querySelector<HTMLElement>('.gn-cell-ai-error')!;
    expect(failed.textContent).toBe('Could not fill');
    expect(failed.getAttribute('aria-description')).toBe('quota');
    expect(grid.getRowData()[0].summary).toBe('ok');
  });

  it('marks every row of a batch failed when the hook throws, and emits the result', async () => {
    const seen = vi.fn();
    make({}, [
      summary(() => {
        throw new Error('offline');
      }),
    ]);
    grid.on('aiColumnFilled', seen);
    await flush();
    expect(host.querySelectorAll('.gn-cell-ai-error').length).toBe(2);
    expect(seen).toHaveBeenCalledWith(
      expect.objectContaining({
        colId: 'summary',
        rowIds: [],
        errors: [
          { rowId: '1', error: 'offline' },
          { rowId: '2', error: 'offline' },
        ],
      }),
    );
  });

  it('splits rows into batches of batchSize, at most concurrency at once', async () => {
    let running = 0;
    let most = 0;
    const sizes: number[] = [];
    const many = Array.from({ length: 7 }, (_, i) => ({
      id: i + 1,
      name: `R${i}`,
      city: '',
      qty: i,
    }));
    make({ rowData: many }, [
      summary(
        async (r) => {
          sizes.push(r.rows.length);
          most = Math.max(most, ++running);
          await flush();
          running--;
          return r.rows.map(() => 'x');
        },
        { batchSize: 3, concurrency: 1 },
      ),
    ]);
    await grid.fillAiColumn('summary');
    expect(sizes).toEqual([3, 3, 1]);
    expect(most).toBe(1);
    expect(grid.getRowData().every((r) => r.summary === 'x')).toBe(true);
  });

  it('fills a row again when a column it depends on changes, not for other columns', async () => {
    const fill = vi.fn((r: AiFillRequest<Row>) =>
      r.rows.map((x) => `${x.data.name}:${x.data.qty}`),
    );
    make({}, [summary(fill, { dependsOn: ['qty'] })]);
    await flush();
    fill.mockClear();
    grid.setValue('1', 'city', 'DN');
    await flush();
    expect(fill).not.toHaveBeenCalled();
    grid.setValue('1', 'qty', 99);
    await flush();
    expect(fill).toHaveBeenCalledTimes(1);
    expect(fill.mock.calls[0][0].rows.map((r) => r.id)).toEqual(['1']);
    expect(grid.getRowData()[0].summary).toBe('An:99');
  });

  it('refills on request, and a new prompt reaches the hook', async () => {
    const fill = vi.fn((r: AiFillRequest<Row>) => r.rows.map(() => r.prompt));
    make({}, [summary(fill)]);
    await flush();
    grid.refillAiColumn('summary', [3]);
    await flush();
    expect(fill.mock.calls.at(-1)![0].rows.map((r) => r.id)).toEqual(['3']);
    expect(grid.getRowData()[2].summary).toBe('Sum it up');
    grid.setAiPrompt('summary', 'Shorter');
    await grid.fillAiColumn('summary');
    expect(grid.getRowData().map((r) => r.summary)).toEqual(['Shorter', 'Shorter', 'Shorter']);
  });

  it('aborts the calls on their way when the rows are replaced', async () => {
    let signal!: AbortSignal;
    make({}, [
      summary((r) => {
        signal = r.signal;
        return new Promise(() => {});
      }),
    ]);
    await flush();
    grid.setRowData([{ id: 9, name: 'Z', city: '', qty: 0, summary: 'done' }]);
    expect(signal.aborted).toBe(true);
  });

  it('offers "Fill again" in the header menu of an AI column', async () => {
    make({}, [summary((r) => r.rows.map(() => 'x'))]);
    await flush();
    grid.openHeaderMenu('summary');
    const item = [...document.querySelectorAll('.gn-menu-item')].find((m) =>
      m.textContent?.includes('Fill again'),
    );
    expect(item).toBeTruthy();
  });
});

describe('smart paste', () => {
  const answer = [
    { name: 'Dung', city: 'DN', qty: '7' },
    { colour: 'red', name: 'Em' },
  ];

  it('adds the rows the hook returns, parsed by column, and reports what it left out', async () => {
    const hook = vi.fn((_t: string, _c: SmartPasteContext) => answer);
    make({ smartPaste: hook });
    const seen = vi.fn();
    grid.on('smartPasted', seen);
    const res = await grid.smartPaste({ text: 'Dung from Da Nang wants 7' });
    expect(hook.mock.calls[0][0]).toBe('Dung from Da Nang wants 7');
    const ctx = hook.mock.calls[0][1];
    expect(ctx.into).toBe('new');
    expect(ctx.columns.map((c) => c.colId)).toEqual(['name', 'city', 'qty']);
    expect(ctx.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(res.errors).toEqual([]);
    expect(res.skipped).toEqual(['2.colour']);
    expect(res.rowIds).toHaveLength(2);
    const data = grid.getRowData();
    const added = ['Dung', 'Em'].map((n) => data.find((r) => r.name === n));
    expect(added[0]).toMatchObject({ name: 'Dung', city: 'DN', qty: 7 });
    expect(added[1]).toMatchObject({ name: 'Em' });
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('writes from the focused row down with into: rows, as one paste', async () => {
    make({ smartPaste: () => [{ qty: 1 }, { qty: 2 }, { qty: 3 }] });
    grid.setFocusedCell(1, 0);
    const res = await grid.smartPaste({ text: 'x', into: 'rows' });
    expect(grid.getRowData().map((r) => r.qty)).toEqual([5, 1, 2]);
    expect(res.skipped).toEqual(['3']);
    grid.undo();
    expect(grid.getRowData().map((r) => r.qty)).toEqual([5, 12, 30]);
  });

  it('says why when it cannot run', async () => {
    make();
    expect((await grid.smartPaste({ text: 'x' })).errors).toEqual(['Smart paste is not set up.']);
    grid.destroy();
    make({ smartPaste: () => 'nope' as never });
    expect((await grid.smartPaste({ text: '  ' })).errors).toEqual(['There is no text to paste.']);
    expect((await grid.smartPaste({ text: 'x' })).errors).toEqual([
      'The answer was not a list of rows.',
    ]);
  });

  it('takes the text of the paste event that follows Ctrl+Shift+V', async () => {
    const hook = vi.fn(() => [{ name: 'Pasted' }]);
    make({ smartPaste: hook });
    const scroller = host.querySelector<HTMLElement>('.gn-scroller')!;
    scroller.focus();
    scroller.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'V', ctrlKey: true, shiftKey: true, bubbles: true }),
    );
    const paste = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(paste, 'clipboardData', {
      value: { getData: () => 'Pasted from mail' },
    });
    document.dispatchEvent(paste);
    await flush();
    expect(paste.defaultPrevented).toBe(true);
    expect(hook).toHaveBeenCalledWith('Pasted from mail', expect.anything());
    expect(grid.getRowData().some((r) => r.name === 'Pasted')).toBe(true);
  });
});

describe('agent tools', () => {
  it('lists read tools by default and edit tools on request, with the column ids', () => {
    make();
    const names = grid.getAgentTools().map((t) => t.name);
    expect(names).toEqual([
      'describe_grid',
      'read_rows',
      'summarize_column',
      'set_view',
      'reset_view',
    ]);
    const all = grid.getAgentTools({ edits: true, prefix: 'orders_' });
    expect(all.map((t) => t.name)).toContain('orders_update_cells');
    const summarize = all.find((t) => t.name === 'orders_summarize_column')!;
    expect(summarize.inputSchema).toMatchObject({
      type: 'object',
      properties: { colId: { enum: ['name', 'city', 'qty'] } },
    });
  });

  it('maps the definitions to the Anthropic and OpenAI shapes', () => {
    make();
    const [first] = grid.getAgentTools();
    expect(agentToolsAs([first], 'anthropic')[0]).toEqual({
      name: 'describe_grid',
      description: first.description,
      input_schema: first.inputSchema,
    });
    expect(agentToolsAs([first], 'openai')[0]).toEqual({
      type: 'function',
      function: {
        name: 'describe_grid',
        description: first.description,
        parameters: first.inputSchema,
      },
    });
    expect(agentToolsAs([first], 'mcp')[0]).toEqual(first);
  });

  it('describes, reads and summarizes', async () => {
    make();
    const d = await grid.runAgentTool('describe_grid', {});
    expect(d.isError).toBeUndefined();
    expect(JSON.parse(d.content[0].text)).toMatchObject({ rowsShown: 3, rowsTotal: 3 });
    const r = await grid.runAgentTool('read_rows', { offset: 1, limit: 1, columns: ['name'] });
    expect(r.structuredContent).toEqual({
      offset: 1,
      total: 3,
      rows: [{ id: '2', name: 'Binh' }],
      more: true,
    });
    const s = await grid.runAgentTool('summarize_column', { colId: 'qty' });
    expect(s.structuredContent).toMatchObject({ count: 3, sum: 47, min: 5, max: 30 });
    const c = await grid.runAgentTool('summarize_column', { colId: 'city' });
    expect(c.structuredContent).toMatchObject({
      distinct: 2,
      top: [
        { value: 'HN', count: 2 },
        { value: 'HCM', count: 1 },
      ],
    });
  });

  it('sets and resets the view, and refuses a bad one with the reason', async () => {
    make();
    const res = await grid.runAgentTool('set_view', {
      sort: [{ colId: 'qty', dir: 'desc' }],
      filter: { city: { op: 'equals', value: 'HN' } },
    });
    expect(res.isError).toBeUndefined();
    expect(grid.getDisplayedRows().map((r) => r.name)).toEqual(['Chi', 'An']);
    const bad = await grid.runAgentTool('set_view', { sort: [{ colId: 'nope', dir: 'asc' }] });
    expect(bad.isError).toBe(true);
    expect(bad.content[0].text).toMatch(/nope/);
    await grid.runAgentTool('reset_view', {});
    expect(grid.getDisplayedRows()).toHaveLength(3);
  });

  it('edits only when edits are on, through the grid’s checks', async () => {
    make({
      columns: [
        { field: 'name', header: 'Name', editable: true },
        { field: 'city', header: 'City', editable: false },
        { field: 'qty', header: 'Quantity', type: 'number', editable: true },
      ],
    });
    const off = await grid.runAgentTool('update_cells', { changes: [] });
    expect(off.isError).toBe(true);
    const o = { edits: true };
    const up = await grid.runAgentTool(
      'update_cells',
      {
        changes: [
          { rowId: '1', colId: 'qty', value: '41' },
          { rowId: '1', colId: 'city', value: 'X' },
          { rowId: '99', colId: 'qty', value: 1 },
        ],
      },
      o,
    );
    expect(up.structuredContent).toMatchObject({ written: 1 });
    expect((up.structuredContent as { skipped: unknown[] }).skipped).toHaveLength(2);
    expect(grid.getRowData()[0].qty).toBe(41);
    const add = await grid.runAgentTool('add_rows', { rows: [{ name: 'New', qty: '3' }] }, o);
    const [id] = (add.structuredContent as { rowIds: string[] }).rowIds;
    expect(grid.getRowData().find((r) => r.name === 'New')).toMatchObject({ qty: 3 });
    const del = await grid.runAgentTool('delete_rows', { rowIds: [id] }, o);
    expect(del.structuredContent).toEqual({ deleted: [id] });
    expect(grid.getRowData()).toHaveLength(3);
  });

  it('answers an unknown tool or column with an error result, not a throw', async () => {
    make();
    expect((await grid.runAgentTool('drop_table', {})).isError).toBe(true);
    const r = await grid.runAgentTool('summarize_column', { colId: 'nope' });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/Columns: name, city, qty/);
    // another grid's prefix
    expect((await grid.runAgentTool('x_describe_grid', {}, { prefix: 'y_' })).isError).toBe(true);
  });
});
