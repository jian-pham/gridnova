import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions, type RowNode } from '../src';

interface Row {
  id: number;
  team: string;
  name: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

const rows = (): Row[] => [
  { id: 1, team: 'A', name: 'apple', qty: 2 },
  { id: 2, team: 'A', name: 'banana', qty: 5 },
  { id: 3, team: 'B', name: 'cherry', qty: 1 },
  { id: 4, team: 'B', name: 'durian', qty: 9 },
];

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'team' },
      { field: 'name' },
      { field: 'qty', type: 'number', aggregate: 'sum', editable: true },
    ],
    rowData: rows(),
    getRowId: (r) => r.id,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const nodes = (): RowNode<Row>[] =>
  Array.from({ length: grid.getDisplayedRowCount() }, (_, i) => grid.getNodeAt(i)!);
const describeRows = () =>
  nodes().map((n) =>
    n.total
      ? `${n.total}:${n.group!.label}=${n.group!.aggregates.qty}`
      : n.group
        ? `group:${n.group.label}`
        : n.data.name,
  );
const rowEl = (id: string) =>
  [...host.querySelectorAll<HTMLElement>('.gn-pane-center .gn-row')].find((r) => {
    const i = Number(r.dataset.r);
    return grid.getNodeAt(i)?.id === id;
  });

describe('group total rows', () => {
  it('adds a total row under each open group and leaves the open group row empty', () => {
    grid = make({ groupBy: ['team'], groupDefaultExpanded: true, groupTotalRow: 'bottom' });
    expect(describeRows()).toEqual([
      'group:A',
      'apple',
      'banana',
      'group:Total A=7',
      'group:B',
      'cherry',
      'durian',
      'group:Total B=10',
    ]);
    const groupA = nodes()[0];
    const totalA = nodes()[3];
    expect(totalA.total).toBe('group');
    expect(totalA.parent).toBe(groupA);
    const totalRow = rowEl(totalA.id)!;
    expect(totalRow.classList.contains('gn-row-total')).toBe(true);
    expect(totalRow.classList.contains('gn-row-group-total')).toBe(true);
    expect(totalRow.hasAttribute('aria-expanded')).toBe(false);
    const qtyText = (id: string) =>
      rowEl(id)!.querySelector<HTMLElement>('.gn-cell[data-c="2"]')!.textContent;
    expect(qtyText(totalA.id)).toBe('7');
    expect(qtyText(groupA.id)).toBe(''); // the total row shows it
    // a closed group shows its total again, and has no total row
    grid.toggleNode(groupA.id);
    expect(describeRows()[0]).toBe('group:A');
    expect(describeRows()[1]).toBe('group:B');
    expect(qtyText(groupA.id)).toBe('7');
  });

  it('keeps the total rows in step with edits, and they are not data rows', () => {
    grid = make({ groupBy: ['team'], groupDefaultExpanded: true, groupTotalRow: 'bottom' });
    grid.setValue(1, 'qty', 10);
    expect(describeRows()[3]).toBe('group:Total A=15');
    expect(grid.getDisplayedRows().map((r) => r.id)).toEqual([1, 2, 3, 4]);
    // toggling a total row does nothing
    const total = nodes()[3];
    grid.toggleNode(total.id);
    expect(nodes()[3]).toBe(total);
  });

  it('nests: an outer group total comes after its inner groups', () => {
    grid = make({
      rowData: [...rows(), { id: 5, team: 'A', name: 'apple', qty: 4 }],
      groupBy: ['team', 'name'],
      groupDefaultExpanded: 1,
      groupTotalRow: 'bottom',
    });
    expect(describeRows()).toEqual([
      'group:A',
      'group:apple',
      'group:banana',
      'group:Total A=11',
      'group:B',
      'group:cherry',
      'group:durian',
      'group:Total B=10',
    ]);
  });

  it("'top' (and no option) keeps totals in the group row", () => {
    grid = make({ groupBy: ['team'], groupDefaultExpanded: true });
    expect(nodes().some((n) => n.total)).toBe(false);
  });
});

describe('grand total row', () => {
  it("'bottom' and 'top' add a scrolling total row and hide the footer", () => {
    grid = make({ grandTotalRow: 'bottom' });
    expect(describeRows().at(-1)).toBe('grand:Grand total=17');
    expect(host.querySelector<HTMLElement>('.gn-footer')!.style.display).toBe('none');
    expect(grid.getDisplayedRows()).toHaveLength(4);
    const label = rowEl('__grandTotal')!.querySelector('.gn-group-label')!;
    expect(label.textContent).toBe('Grand total');
    expect(rowEl('__grandTotal')!.classList.contains('gn-row-grand-total')).toBe(true);

    grid.setOptions({ grandTotalRow: 'top' });
    expect(describeRows()[0]).toBe('grand:Grand total=17');
    grid.setFilterModel({ qty: { op: 'gt', value: 2 } });
    expect(describeRows()[0]).toBe('grand:Grand total=14');
    grid.setValue(2, 'qty', 6);
    expect(describeRows()[0]).toBe('grand:Grand total=15');
  });

  it("'pinnedBottom' is the footer", () => {
    grid = make({ grandTotalRow: 'pinnedBottom' });
    expect(nodes().some((n) => n.total)).toBe(false);
    expect(host.querySelector<HTMLElement>('.gn-footer')!.style.display).toBe('');
  });

  it('works with groups and exports total rows with their labels', () => {
    grid = make({
      groupBy: ['team'],
      groupDefaultExpanded: true,
      groupTotalRow: 'bottom',
      grandTotalRow: 'bottom',
      localeText: { groupTotal: 'Sum of {group}', grandTotal: 'All' },
    });
    expect(describeRows().at(-1)).toBe('grand:All=17');
    expect(describeRows()[3]).toBe('group:Sum of A=7');
    const csv = grid.getCsv({ includeGroupRows: true });
    expect(csv).toContain('Sum of A');
    expect(csv.trim().split('\n').at(-1)).toContain('All');
  });

  it('with a data source the server totals fill it', async () => {
    grid = make({
      rowData: undefined,
      grandTotalRow: 'top',
      dataSource: {
        getRows: async () => ({ rows: rows(), rowCount: 4, totals: { qty: 99 } }),
      },
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(describeRows()[0]).toBe('grand:Grand total=99');
    expect(describeRows()).toHaveLength(5);
  });
});
