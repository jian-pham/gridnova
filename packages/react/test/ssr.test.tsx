// @vitest-environment node
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GridNova, type ReactColumnDef } from '../src';
import { GridNovaChart } from '../src/chart';

interface Row {
  id: number;
  name: string;
}

const columns: ReactColumnDef<Row>[] = [
  { field: 'name', renderer: (p) => <b>{p.value}</b> },
  { field: 'id' },
];

describe('server rendering', () => {
  it('renders on Node without a DOM: an empty host, the grid starts on the client', () => {
    expect(typeof document).toBe('undefined');
    const html = renderToString(
      <GridNova<Row>
        columns={columns}
        rowData={[{ id: 1, name: 'Ann' }]}
        getRowId={(r) => r.id}
        className="orders"
        icons={{ sortAsc: <svg /> }}
      />,
    );
    expect(html).toBe('<div class="gn-host orders"></div>');
  });

  it('writes no style attribute unless the app passes one (strict CSP)', () => {
    const html = renderToString(<GridNova<Row> columns={columns} rowData={[]} />);
    expect(html).not.toContain('style=');
    expect(renderToString(<GridNova<Row> columns={columns} style={{ width: 300 }} />)).toContain(
      'style="width:300px"',
    );
  });
});

describe('chart server rendering', () => {
  it('renders on Node without a DOM: an empty div, the chart is drawn on the client', () => {
    expect(typeof document).toBe('undefined');
    const html = renderToString(
      <GridNovaChart data={[{ month: 'Jan', sales: 1 }]} type="line" className="sales" />,
    );
    expect(html).toBe('<div class="sales"></div>');
  });
});
