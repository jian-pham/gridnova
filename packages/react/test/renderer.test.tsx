import { act, createContext, useContext } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { GridNova, type Grid, type ReactColumnDef } from '../src';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Row {
  id: number;
  name: string;
  done: boolean;
}

const Theme = createContext('light');

function Badge({ value }: { value: string }) {
  const theme = useContext(Theme);
  return <span className={`badge badge-${theme}`}>{value}</span>;
}

const columns: ReactColumnDef<Row>[] = [
  { field: 'name', renderer: (p) => <Badge value={p.value} /> },
  { field: 'done', renderer: (p) => p.value && <b className="done">✓</b> },
  { field: 'id', headerRenderer: () => <i className="hdr">ID</i> },
];
const rows: Row[] = [
  { id: 1, name: 'Ann', done: true },
  { id: 2, name: 'Bob', done: false },
];

let host: HTMLElement;
afterEach(() => host?.remove());

/** Lets the portal store publish (microtask) and React render it. */
const flush = () => act(async () => {});

describe('React content in cells', () => {
  it('renders JSX through portals with the app context, and cleans up', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    let grid: Grid<Row> | null = null;
    await act(async () => {
      root.render(
        <Theme.Provider value="dark">
          <GridNova<Row>
            ref={(g) => {
              grid = g;
            }}
            columns={columns}
            rowData={rows}
            getRowId={(r) => r.id}
          />
        </Theme.Provider>,
      );
    });
    await flush();

    const badges = [...host.querySelectorAll('.gn-cell .badge')];
    expect(badges.map((b) => b.textContent)).toEqual(['Ann', 'Bob']);
    expect(badges[0].classList.contains('badge-dark')).toBe(true); // context reached the cell
    expect(host.querySelectorAll('.gn-cell .done')).toHaveLength(1); // `false &&` renders nothing
    expect(host.querySelector('.gn-header-leaf .hdr')?.textContent).toBe('ID');

    // new rows: old portals go away, new ones come
    await act(async () => grid!.setRowData([{ id: 3, name: 'Cid', done: false }]));
    await flush();
    expect([...host.querySelectorAll('.gn-cell .badge')].map((b) => b.textContent)).toEqual([
      'Cid',
    ]);

    await act(async () => root.unmount());
    expect(host.querySelector('.badge')).toBeNull();
  });

  it('updates a portal in place when a pushed value redraws its cell', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    let grid: Grid<Row> | null = null;
    await act(async () => {
      root.render(
        <GridNova<Row>
          ref={(g) => {
            grid = g;
          }}
          columns={columns}
          rowData={rows.map((r) => ({ ...r }))}
          getRowId={(r) => r.id}
        />,
      );
    });
    await flush();
    const badge = host.querySelector('.gn-cell .badge')!;
    expect(badge.textContent).toBe('Ann');
    await act(async () => grid!.applyTransaction({ update: [{ id: 1, name: 'Anna' }] }));
    await flush();
    // the same element: React re-rendered the portal instead of mounting a new one
    expect(host.querySelector('.gn-cell .badge')).toBe(badge);
    expect(badge.textContent).toBe('Anna');
    await act(async () => root.unmount());
  });

  it('renders a JSX detail panel with the app context', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    let grid: Grid<Row> | null = null;
    await act(async () => {
      root.render(
        <Theme.Provider value="dark">
          <GridNova<Row>
            ref={(g) => {
              grid = g;
            }}
            columns={[{ field: 'name' }]}
            rowData={rows}
            getRowId={(r) => r.id}
            detailRenderer={({ data }) => <Badge value={`lines of ${data.name}`} />}
          />
        </Theme.Provider>,
      );
    });
    await act(async () => {
      grid!.setDetailOpen(1, true);
    });
    await flush();
    const badge = host.querySelector('.gn-detail .badge')!;
    expect(badge.textContent).toBe('lines of Ann');
    expect(badge.classList.contains('badge-dark')).toBe(true);
    await act(async () => {
      grid!.setDetailOpen(1, false);
    });
    await flush();
    expect(host.querySelector('.gn-detail')).toBeNull();
    await act(async () => root.unmount());
  });
});
