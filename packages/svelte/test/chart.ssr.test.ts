import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { GridNovaChart } from '../src/chart';

describe('server rendering of <GridNovaChart>', () => {
  it('renders an empty element on Node: the chart is drawn in the browser', () => {
    expect(typeof document).toBe('undefined');
    const { body } = render(GridNovaChart, {
      props: { data: [{ month: 'Jan', sales: 1 }], class: 'sales' } as never,
    });
    expect(body.replace(/<!--[\s\S]*?-->/g, '')).toBe('<div class="sales"></div>');
  });
});
