// @vitest-environment node
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { describe, expect, it } from 'vitest';
import { GridNova, type VueColumnDef } from '../src';
import { GridNovaChart } from '../src/chart';

interface Row {
  id: number;
  name: string;
}

const columns: VueColumnDef<Row>[] = [
  { field: 'name', renderer: (p) => h('b', p.value) },
  { field: 'id' },
];

describe('server rendering', () => {
  it('renders on Node without a DOM: an empty host, no style attribute', async () => {
    expect(typeof document).toBe('undefined');
    const app = createSSRApp({
      render: () => h(GridNova, { columns: columns as never, rowData: [{ id: 1, name: 'Ann' }] }),
    });
    const html = await renderToString(app);
    expect(html).toBe('<div class="gn-host"></div>');
  });
});

describe('chart server rendering', () => {
  it('renders on Node without a DOM: an empty div, the chart is drawn on the client', async () => {
    expect(typeof document).toBe('undefined');
    const app = createSSRApp({
      render: () => h(GridNovaChart, { data: [{ month: 'Jan', sales: 1 }], type: 'line' }),
    });
    expect(await renderToString(app)).toBe('<div></div>');
  });
});
