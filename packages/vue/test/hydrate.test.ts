import { createSSRApp, h, nextTick } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GridNova, type VueColumnDef } from '../src';

interface Row {
  id: number;
  name: string;
}

const columns: VueColumnDef<Row>[] = [{ field: 'name', renderer: (p) => h('b', p.value) }];
const Page = {
  render: () => h(GridNova, { columns: columns as never, rowData: [{ id: 1, name: 'Ann' }] }),
};

let host: HTMLElement;
afterEach(() => host?.remove());

describe('hydration', () => {
  it('hydrates server markup without a mismatch, then starts the grid', async () => {
    host = document.createElement('div');
    host.innerHTML = await renderToString(createSSRApp(Page));
    document.body.appendChild(host);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const app = createSSRApp(Page);
    app.mount(host);
    await nextTick();
    await Promise.resolve();
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    warn.mockRestore();
    error.mockRestore();
    expect(host.querySelector('.gn-host > .gn-root')).not.toBeNull();
    expect(host.querySelector('.gn-cell b')?.textContent).toBe('Ann');
    app.unmount();
  });
});
