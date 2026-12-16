import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type ColumnDef, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  code: string | null;
  region: string;
}

let host: HTMLElement;
let grid: Grid<Row>;

/** A fake server: each call waits until the test answers it. */
function fakeServer() {
  const calls: Array<{
    value: string;
    row: Row;
    signal: AbortSignal;
    answer: (message?: string) => void;
    fail: () => void;
  }> = [];
  const check = vi.fn(
    (value: string, row: Row, { signal }: { signal: AbortSignal }) =>
      new Promise<string | undefined>((resolve, reject) => {
        // a copy: the grid changes the row object in place
        calls.push({
          value,
          row: { ...row },
          signal,
          answer: resolve,
          fail: () => reject(new Error('down')),
        });
      }),
  );
  return { calls, check };
}

function make(columns: ColumnDef<Row>[], extra: Partial<GridOptions<Row>> = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns,
    rowData: [
      { id: 1, code: 'AAA', region: 'North' },
      { id: 2, code: 'BBB', region: 'North' },
    ],
    getRowId: (r) => r.id,
    editable: true,
    ...extra,
  });
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const errors = (id: number) => grid.getNode(id)!.errors ?? {};

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

describe('asyncValidator', () => {
  it('marks the cell when the answer comes, and shows it is waiting', async () => {
    const server = fakeServer();
    make([{ field: 'code', header: 'Code', asyncValidator: server.check }]);
    grid.setValue(1, 'code', 'BBB');
    expect(server.calls).toHaveLength(1);
    expect(grid.isValidating).toBe(true);
    server.calls[0].answer('Code is taken');
    await flush();
    expect(errors(1).code).toBe('Code is taken');
    expect(grid.isValidating).toBe(false);
  });

  it('closes the editor at once', () => {
    const server = fakeServer();
    make([{ field: 'code', header: 'Code', asyncValidator: server.check }]);
    grid.setFocusedCell(0, 'code');
    grid.startEditing();
    host.querySelector<HTMLInputElement>('.gn-editor')!.value = 'ZZZ';
    expect(grid.stopEditing()).toBe(true);
    expect(grid.getValue(1, 'code')).toBe('ZZZ');
    expect(server.calls.map((c) => c.value)).toEqual(['ZZZ']);
  });

  it('aborts the old check when the value changes again, and ignores its answer', async () => {
    const server = fakeServer();
    make([{ field: 'code', header: 'Code', asyncValidator: server.check }]);
    grid.setValue(1, 'code', 'BBB');
    grid.setValue(1, 'code', 'CCC');
    expect(server.calls[0].signal.aborted).toBe(true);
    server.calls[0].answer('Code is taken');
    server.calls[1].answer();
    await flush();
    expect(errors(1).code).toBeUndefined();
  });

  it('does not ask again for a value it has an answer for', async () => {
    const server = fakeServer();
    make([{ field: 'code', header: 'Code', asyncValidator: server.check }]);
    grid.setValue(1, 'code', 'BBB');
    server.calls[0].answer('Code is taken');
    await flush();
    grid.setValue(1, 'code', 'CCC');
    server.calls[1].answer();
    await flush();
    grid.undo(); // back to BBB: the answer is known
    expect(server.calls).toHaveLength(2);
    expect(errors(1).code).toBe('Code is taken');
  });

  it('asks again when a column it depends on changes', async () => {
    const server = fakeServer();
    make([
      { field: 'code', header: 'Code', dependsOn: ['region'], asyncValidator: server.check },
      { field: 'region' },
    ]);
    grid.setValue(1, 'code', 'BBB');
    server.calls[0].answer();
    await flush();
    grid.setValue(1, 'region', 'South');
    expect(server.calls.map((c) => [c.value, c.row.region])).toEqual([
      ['BBB', 'North'],
      ['BBB', 'South'],
    ]);
  });

  it('skips blank cells and cells that fail other checks', () => {
    const server = fakeServer();
    make([
      {
        field: 'code',
        header: 'Code',
        rules: [{ type: 'minLength', value: 3 }],
        asyncValidator: server.check,
      },
    ]);
    grid.setValue(1, 'code', '');
    grid.setValue(1, 'code', 'X');
    expect(server.calls).toHaveLength(0);
    expect(errors(1).code).toBe('Code must have at least 3 characters');
  });

  it('marks the cell when the check itself fails', async () => {
    const server = fakeServer();
    make([{ field: 'code', header: 'Code', asyncValidator: server.check }]);
    grid.setValue(1, 'code', 'ZZZ');
    server.calls[0].fail();
    await flush();
    expect(errors(1).code).toBe('Could not check Code');
  });

  it('save() waits for the answers and refuses a taken code', async () => {
    const server = fakeServer();
    make([{ field: 'code', header: 'Code', asyncValidator: server.check }]);
    grid.setValue(1, 'code', 'BBB');
    const handler = vi.fn();
    const saving = grid.save(handler);
    await flush();
    server.calls[0].answer('Code is taken');
    const result = await saving;
    expect(result).toMatchObject({ ok: false, reason: 'invalid' });
    expect(result.errors).toEqual([{ rowId: '1', colId: 'code', message: 'Code is taken' }]);
    expect(handler).not.toHaveBeenCalled();
  });

  it('save() asks about changed cells that were never checked, then saves', async () => {
    const server = fakeServer();
    make([{ field: 'code', header: 'Code', asyncValidator: server.check }]);
    grid.addRows([{ id: 3, code: 'NEW', region: 'West' }]);
    const handler = vi.fn();
    const saving = grid.save(handler);
    await flush();
    expect(server.calls.map((c) => c.value)).toEqual(['NEW']);
    server.calls[0].answer();
    const result = await saving;
    expect(result).toMatchObject({ ok: true, saved: 1 });
    expect(handler).toHaveBeenCalledOnce();
  });

  it('validateAsync() includes the answers', async () => {
    const server = fakeServer();
    make([{ field: 'code', header: 'Code', asyncValidator: server.check }]);
    grid.setValue(2, 'code', 'AAA');
    const checking = grid.validateAsync({ onlyChanged: true, focus: false });
    await flush();
    server.calls[0].answer('Code is taken');
    expect(await checking).toEqual([
      expect.objectContaining({ rowId: '2', colId: 'code', message: 'Code is taken' }),
    ]);
  });

  it('marks the waiting cell for screen readers', async () => {
    const server = fakeServer();
    make([{ field: 'code', header: 'Code', asyncValidator: server.check }]);
    grid.setValue(1, 'code', 'ZZZ');
    await flush();
    await new Promise((r) => requestAnimationFrame(r));
    const waiting = host.querySelector('.gn-cell-validating');
    expect(waiting?.getAttribute('aria-busy')).toBe('true');
    server.calls[0].answer();
    await flush();
    await new Promise((r) => requestAnimationFrame(r));
    expect(host.querySelector('.gn-cell-validating')).toBeNull();
  });
});

describe('asyncValidationTimeout', () => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it('aborts a check that takes too long and marks the cell', async () => {
    const server = fakeServer();
    const seen = vi.fn();
    make([{ field: 'code', header: 'Code', asyncValidator: server.check }], {
      asyncValidationTimeout: 20,
    });
    grid.on('validationError', seen);
    grid.setValue(1, 'code', 'ZZZ');
    await wait(40);
    expect(server.calls[0].signal.aborted).toBe(true);
    expect((server.calls[0].signal.reason as DOMException).name).toBe('TimeoutError');
    expect(errors(1).code).toBe('Checking Code took too long');
    expect(grid.isValidating).toBe(false);
    expect(seen).toHaveBeenCalledWith(
      expect.objectContaining({ colId: 'code', message: 'Checking Code took too long' }),
    );
    // a late answer changes nothing
    server.calls[0].answer();
    await flush();
    expect(errors(1).code).toBe('Checking Code took too long');
  });

  it('lets save() finish when the server never answers', async () => {
    const server = fakeServer();
    make([{ field: 'code', header: 'Code', asyncValidator: server.check }], {
      asyncValidationTimeout: 20,
    });
    grid.setValue(1, 'code', 'ZZZ');
    const handler = vi.fn();
    const result = await grid.save(handler);
    expect(result).toMatchObject({ ok: false, reason: 'invalid' });
    expect(result.errors).toEqual([
      { rowId: '1', colId: 'code', message: 'Checking Code took too long' },
    ]);
    expect(handler).not.toHaveBeenCalled();
  });

  it('keeps an answer that comes in time', async () => {
    const server = fakeServer();
    make([{ field: 'code', header: 'Code', asyncValidator: server.check }], {
      asyncValidationTimeout: 30,
    });
    grid.setValue(1, 'code', 'BBB');
    server.calls[0].answer('Code is taken');
    await wait(50);
    expect(server.calls[0].signal.aborted).toBe(false);
    expect(errors(1).code).toBe('Code is taken');
  });

  it('waits without a limit with 0', async () => {
    const server = fakeServer();
    make([{ field: 'code', header: 'Code', asyncValidator: server.check }], {
      asyncValidationTimeout: 0,
    });
    grid.setValue(1, 'code', 'BBB');
    await wait(30);
    expect(grid.isValidating).toBe(true);
    server.calls[0].answer();
    await flush();
    expect(grid.isValidating).toBe(false);
    expect(errors(1).code).toBeUndefined();
  });
});
