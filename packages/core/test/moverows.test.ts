import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type ColumnDef, type Grid, type GridOptions } from '../src';

// Round 6, item 94: when a push moves rows, the rows that stay in view keep their elements
// (moved, values written in place); rows coming into view are built, rows leaving removed.

interface Row {
  id: number;
  name: string;
  price: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

const data = (n: number): Row[] =>
  Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `r${i + 1}`, price: (i + 1) * 10 }));

function make(n: number, extra: Partial<GridOptions<Row>> = {}, columns?: ColumnDef<Row>[]) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: columns ?? [{ field: 'name' }, { field: 'price', type: 'number', aggregate: 'sum' }],
    rowData: data(n),
    getRowId: (r) => r.id,
    ...extra,
  });
  grid.setSortModel([{ colId: 'price', dir: 'asc' }]);
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
});

afterEach(() => {
  grid?.destroy();
  host?.remove();
  delete (HTMLElement.prototype as unknown as { animate?: unknown }).animate;
  vi.unstubAllGlobals();
});

const core = () => (grid as any).core;
const rowOf = (id: number) =>
  host.querySelector<HTMLElement>(`.gn-pane-center .gn-row[data-row-id="${id}"]`);
const centerRows = () => [...host.querySelectorAll<HTMLElement>('.gn-pane-center .gn-row')];

/** Every row element of the body as text with its classes and attributes in a fixed order. */
function snapshot(): string {
  const norm = (e: Element): string => {
    const attrs = e
      .getAttributeNames()
      .filter((a) => a !== 'class' && a !== 'id')
      .sort()
      .map((a) => `${a}=${e.getAttribute(a)}`);
    const cls = [...e.classList].sort().join('.');
    const kids = [...e.childNodes]
      .map((c) => (c.nodeType === 1 ? norm(c as Element) : (c.nodeValue ?? '')))
      .join('');
    return `<${e.nodeName} ${cls} ${attrs.join(' ')}>${kids}</>`;
  };
  return [...host.querySelectorAll('.gn-body .gn-row')]
    .map((r) => norm(r))
    .sort()
    .join('\n');
}

describe('a push that moves rows', () => {
  it('keeps the elements of the rows that stay in view', () => {
    make(10);
    const before = new Map(centerRows().map((r) => [r.dataset.rowId, r]));
    const cell = rowOf(3)!.querySelector('.gn-cell')!;
    // r1 goes to the bottom: every other row moves up one place
    grid.applyTransaction({ update: [{ id: 1, price: 999 }] });
    expect(grid.getDisplayedRows().map((r) => r.id)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 1]);
    for (const [id, el] of before) expect(rowOf(Number(id)), `row ${id}`).toBe(el);
    expect(rowOf(3)!.querySelector('.gn-cell')).toBe(cell);
    const r1 = rowOf(1)!;
    expect(r1.dataset.r).toBe('9');
    expect(r1.classList.contains('gn-row-odd')).toBe(true);
    expect(r1.classList.contains('gn-row-even')).toBe(false);
    expect(r1.style.transform).toBe(`translateY(${9 * core().rowHeight}px)`);
    expect(r1.textContent).toContain('999');
    expect(rowOf(2)!.dataset.r).toBe('0');
    expect(rowOf(2)!.classList.contains('gn-row-even')).toBe(true);
    // the same rows a full rebuild draws
    const kept = snapshot();
    core().renderer.redraw();
    expect(rowOf(2)).not.toBe(before.get('2'));
    expect(snapshot()).toBe(kept);
  });

  it('builds the rows coming into view and removes the ones leaving', async () => {
    make(200, { rowBuffer: 0 });
    const shown = () => new Set(centerRows().map((r) => r.dataset.rowId));
    const first = shown();
    expect(first.has('1')).toBe(true);
    expect(first.has('150')).toBe(false);
    const kept = rowOf(5);
    let built = 0;
    const watch = new MutationObserver((list) => {
      for (const m of list)
        for (const n of m.addedNodes) if ((n as HTMLElement).classList?.contains('gn-row')) built++;
    });
    watch.observe(host, { childList: true, subtree: true });
    // r1 leaves the view (to the bottom), r150 comes in at the top
    grid.applyTransaction({
      update: [
        { id: 1, price: 99999 },
        { id: 150, price: 0 },
      ],
    });
    expect(rowOf(1)).toBeNull();
    expect(rowOf(150)!.dataset.r).toBe('0');
    expect(rowOf(5)).toBe(kept);
    expect(rowOf(5)!.dataset.r).toBe('4');
    await Promise.resolve();
    // just r150's row element (one pane has columns)
    expect(built).toBe(1);
    watch.disconnect();
    const kept2 = snapshot();
    core().renderer.redraw();
    expect(snapshot()).toBe(kept2);
  });

  it('slides kept rows to their new place with animateRows', () => {
    const calls: string[] = [];
    (HTMLElement.prototype as unknown as { animate: unknown }).animate = function (
      this: HTMLElement,
      frames: Array<{ transform: string }>,
    ) {
      if (this.parentElement?.classList.contains('gn-pane-center'))
        calls.push(`${this.dataset.rowId}: ${frames[0].transform} → ${frames[1].transform}`);
      return {} as Animation;
    };
    make(3, { animateRows: true });
    const r1 = rowOf(1);
    grid.applyTransaction({ update: [{ id: 1, price: 999 }] });
    const h = core().rowHeight;
    expect(rowOf(1)).toBe(r1);
    expect(calls).toEqual([
      `2: translateY(${h}px) → translateY(0px)`,
      `3: translateY(${2 * h}px) → translateY(${h}px)`,
      `1: translateY(0px) → translateY(${2 * h}px)`,
    ]);
  });

  it('gives mounted content the new value in the kept cell', () => {
    const mounted: string[] = [];
    const updated: string[] = [];
    make(3, {}, [
      {
        field: 'name',
        renderer: (p) => ({
          mount: (el: HTMLElement) => {
            mounted.push(String(p.value));
            el.textContent = String(p.value);
          },
          update: (el: HTMLElement) => {
            updated.push(String(p.value));
            el.textContent = String(p.value);
            return true;
          },
        }),
      },
      { field: 'price', type: 'number' },
    ]);
    mounted.length = 0;
    const cell = rowOf(2)!.querySelector('.gn-cell')!;
    const mount = rowOf(1)!.querySelector('.gn-mount')!;
    grid.applyTransaction({ update: [{ id: 1, price: 999, name: 'moved' }] });
    expect(rowOf(2)!.querySelector('.gn-cell')).toBe(cell);
    expect(mounted).toEqual([]);
    expect(updated).toContain('moved');
    expect(rowOf(1)!.querySelector('.gn-mount')).toBe(mount);
    expect(rowOf(1)!.textContent).toContain('moved');
  });

  it('builds the rows again where rows cannot be kept (merged cells)', () => {
    make(4, {}, [
      { field: 'name', merge: true },
      { field: 'price', type: 'number' },
    ]);
    const r2 = rowOf(2);
    grid.applyTransaction({ update: [{ id: 1, price: 999 }] });
    expect(rowOf(2)).not.toBe(r2);
    expect(rowOf(2)!.dataset.r).toBe('0');
  });
});
