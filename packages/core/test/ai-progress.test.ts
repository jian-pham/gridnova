import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type AiServerFillRequest, type Grid, type GridOptions } from '../src';
import { vi as viText } from '../src/locales/vi';
import { headerMenuItems } from '../src/ui/headerMenu';

interface Row {
  id: number;
  name: string;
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
/** Past the announcer's pause. */
const announced = async () => {
  await new Promise((r) => setTimeout(r, 350));
  return host.querySelector<HTMLElement>('.gn-live')!.textContent!.trim();
};

/** A server of 250 rows whose whole-column fill waits for `finish()`. */
function make(options: Partial<GridOptions<Row>> = {}) {
  const table: Row[] = Array.from({ length: 250 }, (_, i) => ({ id: i + 1, name: `Row ${i + 1}` }));
  const requests: AiServerFillRequest[] = [];
  const control = { finish: () => {}, fail: (_e: Error) => {} };
  const fillServer = (r: AiServerFillRequest) => {
    requests.push(r);
    if (r.rowIds) return Object.fromEntries(r.rowIds.map((id) => [id, `one ${id}`]));
    return new Promise<void>((resolve, reject) => {
      control.finish = () => {
        for (const row of table) row.summary = `all ${row.id}`;
        resolve();
      };
      control.fail = reject;
    });
  };
  host = document.createElement('div');
  host.style.height = '300px';
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [
      { field: 'name', header: 'Name' },
      { field: 'summary', header: 'Summary', ai: { fillServer } },
    ],
    dataSource: {
      getRows: (p) => ({
        rows: table.slice(p.startRow, p.endRow).map((r) => ({ ...r })),
        rowCount: table.length,
      }),
    },
    getRowId: (r) => r.id,
    ...options,
  });
  return { table, requests, control };
}

const header = () => host.querySelector<HTMLElement>('.gn-header-leaf[data-col-id="summary"]')!;
const bar = () => header().querySelector<HTMLElement>('.gn-ai-progress');

describe('progress of a server-wide AI fill', () => {
  it('shows a bar and how far the fill is in the header, and announces start and end', async () => {
    const { requests, control } = make();
    await settle();
    expect(requests[0].rowIds).toBeDefined();
    // a batch of loaded rows reports nothing: its cells show their own loading state
    expect(requests[0].report).toBeUndefined();
    expect(bar()).toBeNull();

    const done = grid.fillAiColumn('summary');
    await settle();
    const whole = requests.find((r) => !r.rowIds)!;
    expect(typeof whole.report).toBe('function');
    // before the first report: a bar with no share
    expect(bar()).not.toBeNull();
    expect(header().querySelector('.gn-ai-progress-indeterminate')).not.toBeNull();
    expect(header().getAttribute('aria-busy')).toBe('true');
    expect(bar()!.getAttribute('aria-hidden')).toBe('true');
    expect(await announced()).toBe('Filling Summary…');

    whole.report!({ done: 120, total: 250 });
    expect(header().querySelector('.gn-ai-progress-text')!.textContent).toBe('120 of 250');
    expect(header().querySelector<HTMLElement>('.gn-ai-progress-bar')!.style.width).toBe('48%');
    expect(header().getAttribute('aria-description')).toBe('120 of 250');
    expect((grid as any).core.ai.progressOf('summary')).toEqual({ done: 120, total: 250 });
    // a server that does not know the total
    whole.report!({ done: 1200 });
    expect(header().querySelector('.gn-ai-progress-text')!.textContent).toBe('1,200 filled');
    // the header drawn again keeps the bar
    (grid as any).core.renderer.refresh();
    expect(header().querySelector('.gn-ai-progress-text')!.textContent).toBe('1,200 filled');

    control.finish();
    await done;
    await settle();
    expect(bar()).toBeNull();
    expect(header().hasAttribute('aria-busy')).toBe(false);
    expect(header().hasAttribute('aria-description')).toBe(false);
    expect(await announced()).toBe('Summary filled');
    // reports after the end change nothing
    whole.report!({ done: 5, total: 10 });
    expect(bar()).toBeNull();
  });

  it('announces a failed fill and drops the bar', async () => {
    const { control } = make();
    await settle();
    void grid.fillAiColumn('summary');
    await settle();
    control.fail(new Error('Quota'));
    await settle();
    expect(bar()).toBeNull();
    expect(await announced()).toBe('Could not fill Summary');
  });

  it('is cancelled with cancelAiFill: the signal aborts and waiting rows stay blank', async () => {
    const { requests } = make();
    await settle();
    expect(grid.cancelAiFill('summary')).toBe(false);
    const done = grid.fillAiColumn('summary');
    let resolved = false;
    void done.then(() => (resolved = true));
    await settle();
    const whole = requests.find((r) => !r.rowIds)!;
    const core = (grid as any).core;
    // row 1 was filled by its batch; reload it blank to wait for the whole fill
    grid.refillAiColumn('summary');
    await settle();
    const again = requests.filter((r) => !r.rowIds).at(-1)!;
    expect(whole.signal.aborted).toBe(true);
    expect(core.ai.stateOfCell('summary', '1')).toBe('loading');

    expect(grid.cancelAiFill('summary')).toBe(true);
    expect(again.signal.aborted).toBe(true);
    expect(bar()).toBeNull();
    expect(core.ai.stateOfCell('summary', '1')).toBeNull();
    await settle();
    expect(resolved).toBe(true);
    expect(await announced()).toBe('Stopped filling Summary');
    // not asked again on the next draws
    const count = requests.length;
    core.renderer.refresh();
    await settle();
    expect(requests.length).toBe(count);
    // until it is filled again
    void grid.fillAiColumn('summary');
    await settle();
    expect(requests.length).toBe(count + 1);
  });

  it('offers Stop filling in the header menu while the column fills', async () => {
    make();
    await settle();
    const core = (grid as any).core;
    const items = () => headerMenuItems(core, core.columns.find('summary')).map((m: any) => m.id);
    expect(items()).toContain('aiRefill');
    expect(items()).not.toContain('aiCancel');
    void grid.fillAiColumn('summary');
    await settle();
    const stop = headerMenuItems(core, core.columns.find('summary')).find(
      (m: any) => m.id === 'aiCancel',
    ) as any;
    expect(stop.label).toBe('Stop filling');
    stop.action();
    expect(bar()).toBeNull();
    expect(items()).not.toContain('aiCancel');
  });

  it('uses the locale texts', async () => {
    const { requests } = make({ localeText: viText, locale: 'vi' });
    await settle();
    void grid.fillAiColumn('summary');
    await settle();
    expect(await announced()).toBe('Đang điền Summary…');
    requests.find((r) => !r.rowIds)!.report!({ done: 1200, total: 2500 });
    expect(header().querySelector('.gn-ai-progress-text')!.textContent).toBe('1.200 / 2.500');
  });

  it('cancels a client fill too', async () => {
    const signals: AbortSignal[] = [];
    host = document.createElement('div');
    host.style.height = '300px';
    document.body.appendChild(host);
    grid = createGrid<Row>(host, {
      columns: [
        { field: 'name', header: 'Name' },
        {
          field: 'summary',
          header: 'Summary',
          ai: {
            fill: ({ signal }) => {
              signals.push(signal);
              return new Promise(() => {});
            },
          },
        },
      ],
      rowData: Array.from({ length: 30 }, (_, i) => ({ id: i + 1, name: `Row ${i + 1}` })),
      getRowId: (r) => r.id,
    });
    await settle();
    expect(signals.length).toBeGreaterThan(0);
    expect(grid.cancelAiFill('summary')).toBe(true);
    expect(signals.every((x) => x.aborted)).toBe(true);
    const count = signals.length;
    (grid as any).core.renderer.refresh();
    await settle();
    expect(signals.length).toBe(count);
    expect((grid as any).core.ai.stateOfCell('summary', '1')).toBeNull();
  });
});
