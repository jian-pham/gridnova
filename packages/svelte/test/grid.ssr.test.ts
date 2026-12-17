import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { GridNova, type SvelteColumnDef } from '../src';

interface Row {
  id: number;
  name: string;
}

const columns: SvelteColumnDef<Row>[] = [{ field: 'name' }, { field: 'id' }];

describe('server rendering', () => {
  it('renders on Node without a DOM: an empty host, no style attribute', () => {
    expect(typeof document).toBe('undefined');
    const { body } = render(GridNova, {
      props: { columns, rowData: [{ id: 1, name: 'Ann' }] } as never,
    });
    const html = body.replace(/<!--[\s\S]*?-->/g, '');
    expect(html).toBe('<div class="gn-host"></div>');
  });

  it('keeps the class and style the app passes', () => {
    const { body } = render(GridNova, {
      props: { columns, rowData: [], class: 'orders', style: 'width: 300px' } as never,
    });
    expect(body).toContain('class="gn-host orders"');
    expect(body).toContain('style="width: 300px"');
  });
});
