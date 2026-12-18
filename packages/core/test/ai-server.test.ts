import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createGrid,
  type AiServerFillRequest,
  type DataSourceParams,
  type Grid,
  type GridOptions,
} from '../src';

interface Row {
  id: number;
  name: string;
  region: string;
  amount: number;
  cost: number;
  summary?: string;
}

let host: HTMLElement;
let grid: Grid<Row>;

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const settle = async () => {
  for (let i = 0; i < 300; i++) await Promise.resolve();
};

/** A server holding 250 rows; the grid loads them in blocks of 100. */
function makeServer() {
  const table: Row[] = Array.from({ length: 250 }, (_, i) => ({
    id: i + 1,
    name: `Row ${i + 1}`,
    region: i % 2 ? 'North' : 'South',
    amount: i,
    cost: 1,
  }));
  const asked: DataSourceParams[] = [];
  return {
    table,
    asked,
    source: {
      getRows: (p: DataSourceParams) => {
        asked.push(p);
        const rows = table.slice(p.startRow, p.endRow).map((r) => ({ ...r }));
        return { rows, rowCount: table.length };
      },
    },
  };
}

function make(
  fillServer: (r: AiServerFillRequest) => unknown,
  options: Partial<GridOptions<Row>> = {},
  fill?: () => unknown,
) {
  const server = makeServer();
  host = document.createElement('div');
  host.style.height = '300px';
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [
      { field: 'name', header: 'Name', editable: true },
      { field: 'amount', header: 'Amount', type: 'number' },
      {
        field: 'summary',
        header: 'Summary',
        ai: { fillServer: fillServer as never, fill: fill as never, prompt: 'Sum it up' },
      },
    ],
    dataSource: server.source,
    getRowId: (r) => r.id,
    ...options,
  });
  return server;
}

const summaries = () => grid.getRowData().map((r) => r.summary ?? null);

describe('AI column over server rows', () => {
  it('asks the server for the loaded rows without a value, then reads them back', async () => {
    const fillServer = vi.fn((r: AiServerFillRequest) => {
      for (const id of r.rowIds!) server.table[Number(id) - 1].summary = `about ${id}`;
    });
    const client = vi.fn();
    const server = make(fillServer, {}, client);
    await settle();
    expect(client).not.toHaveBeenCalled();
    expect(fillServer).toHaveBeenCalled();
    const req = fillServer.mock.calls[0][0];
    expect(req.field).toBe('summary');
    expect(req.prompt).toBe('Sum it up');
    expect(req.refill).toBe(false);
    expect(req.query).toMatchObject({ sort: [], quickFilter: '', groupBy: [] });
    await settle();
    // the rows were loaded again from the server, with its values
    const loaded = summaries().filter((s) => s !== null);
    expect(loaded.length).toBeGreaterThan(0);
    expect(loaded[0]).toBe('about 1');
    // rows the server filled are not asked again on the next draws
    const calls = fillServer.mock.calls.length;
    (grid as any).core.renderer.refresh();
    await settle();
    expect(fillServer.mock.calls.length).toBe(calls);
  });

  it('shows values and errors the server sends back at once', async () => {
    const fillServer = vi.fn((r: AiServerFillRequest) =>
      Object.fromEntries(
        r.rowIds!.map((id) => [id, id === '2' ? { error: 'Too long' } : `v${id}`]),
      ),
    );
    const server = make(fillServer);
    await settle();
    expect(summaries()[0]).toBe('v1');
    // every row came with its value: nothing to read again
    expect(server.asked.length).toBe(1);
    expect((grid as any).core.ai.stateOfCell('summary', '2')).toBe('Too long');
  });

  it('fills every row of the query with fillAiColumn, loading cells while it runs', async () => {
    let finish!: () => void;
    const requests: AiServerFillRequest[] = [];
    const fillServer = (r: AiServerFillRequest) => {
      requests.push(r);
      if (r.rowIds) return {};
      return new Promise<void>((resolve) => {
        finish = () => {
          for (const row of server.table) row.summary = `all ${row.id}`;
          resolve();
        };
      });
    };
    const server = make(fillServer);
    await settle();
    grid.setQuickFilter('Row');
    await settle();
    const before = server.asked.length;
    const done = grid.fillAiColumn('summary');
    await settle();
    const whole = requests.find((r) => !r.rowIds)!;
    expect(whole.refill).toBe(false);
    expect(whole.query.quickFilter).toBe('Row');
    let resolved = false;
    void done.then(() => (resolved = true));
    await settle();
    expect(resolved).toBe(false);
    finish();
    await done;
    await settle();
    expect(server.asked.length).toBeGreaterThan(before);
    expect(summaries()[0]).toBe('all 1');
  });

  it('marks the loaded rows failed when filling the column again throws', async () => {
    make((r) => {
      if (r.rowIds) return Object.fromEntries(r.rowIds.map((id) => [id, 'ok']));
      return Promise.reject(new Error('Quota'));
    });
    await settle();
    const filled = vi.fn();
    grid.on('aiColumnFilled', filled);
    grid.refillAiColumn('summary');
    const core = (grid as any).core;
    expect(core.ai.stateOfCell('summary', '1')).toBe('loading');
    await settle();
    expect(core.ai.stateOfCell('summary', '1')).toBe('Quota');
    expect(filled.mock.calls.at(-1)![0].errors.length).toBeGreaterThan(0);
  });

  it('fills the whole column again with refill, setAiPrompt and the menu', async () => {
    const requests: AiServerFillRequest[] = [];
    make((r) => void requests.push(r));
    await settle();
    grid.setAiPrompt('summary', 'Shorter');
    await settle();
    const whole = requests.filter((r) => !r.rowIds);
    expect(whole).toHaveLength(1);
    expect(whole[0]).toMatchObject({ refill: true, prompt: 'Shorter' });
    grid.refillAiColumn('summary', [5]);
    await settle();
    expect(requests.at(-1)).toMatchObject({ rowIds: ['5'], refill: false });
  });

  it('uses fill as before with rowData', async () => {
    const fillServer = vi.fn();
    const fill = vi.fn((r: { rows: unknown[] }) => r.rows.map(() => 'x'));
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Row>(host, {
      columns: [{ field: 'name' }, { field: 'summary', ai: { fill, fillServer } }],
      rowData: [{ id: 1, name: 'a', region: 'N', amount: 1, cost: 1 }],
      getRowId: (r) => r.id,
    });
    await settle();
    expect(fill).toHaveBeenCalledTimes(1);
    expect(fillServer).not.toHaveBeenCalled();
  });
});

describe('calculated pivot values in the state', () => {
  const ROWS: Row[] = [
    { id: 1, name: 'a', region: 'North', amount: 100, cost: 60 },
    { id: 2, name: 'b', region: 'South', amount: 50, cost: 10 },
  ];
  const makeLocal = () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    return createGrid<Row>(host, {
      columns: [
        { field: 'region' },
        { field: 'amount', type: 'number' },
        { field: 'cost', type: 'number' },
      ],
      rowData: ROWS.map((r) => ({ ...r })),
      getRowId: (r) => r.id,
    });
  };

  it('keeps expressions through getState and setState, and drops functions', () => {
    grid = makeLocal();
    grid.setPivot({
      rows: ['region'],
      values: [
        'amount',
        { field: 'cost', hidden: true },
        { id: 'fn', calculate: (v) => v.amount },
        { id: 'margin', calculate: 'amount - cost', header: 'Margin' },
      ],
    });
    const state = JSON.parse(JSON.stringify(grid.getState(['pivot'])));
    expect(state.pivot.values).toEqual([
      'amount',
      { field: 'cost', hidden: true },
      { id: 'margin', calculate: 'amount - cost', header: 'Margin' },
    ]);
    grid.destroy();
    host.remove();
    grid = makeLocal();
    grid.setState(state);
    const rows = grid.getDisplayedRows() as unknown as Array<Record<string, unknown>>;
    expect(rows.map((r) => r['pivot:2:*'])).toEqual([40, 40]);
  });
});
