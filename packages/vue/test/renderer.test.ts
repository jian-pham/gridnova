import { createApp, defineComponent, h, inject, nextTick, provide, ref } from 'vue';
import { afterEach, describe, expect, it } from 'vitest';
import { GridNova, type VueColumnDef } from '../src';

interface Row {
  id: number;
  name: string;
}

const Badge = defineComponent({
  props: { value: String },
  setup(props) {
    const theme = inject('theme', 'light'); // provided by the app
    const size = inject('size', 'md'); // provided by a parent component
    return () => h('span', { class: `badge badge-${theme} badge-${size}` }, props.value);
  },
});

let host: HTMLElement;
afterEach(() => host?.remove());

describe('Vue content in cells', () => {
  it('mounts vnodes with the app context and unmounts them', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    const columns: VueColumnDef<Row>[] = [
      { field: 'name', renderer: (p) => h(Badge, { value: p.value }) },
      { field: 'id', headerRenderer: () => h('i', { class: 'hdr' }, 'ID') },
    ];
    const rows = ref<Row[]>([
      { id: 1, name: 'Ann' },
      { id: 2, name: 'Bob' },
    ]);
    const Page = defineComponent({
      setup() {
        provide('size', 'sm');
        return () => h(GridNova, { columns: columns as never, rowData: rows.value });
      },
    });
    const app = createApp(Page);
    app.provide('theme', 'dark');
    app.mount(host);
    await nextTick();

    const badges = [...host.querySelectorAll('.gn-cell .badge')];
    expect(badges.map((b) => b.textContent)).toEqual(['Ann', 'Bob']);
    expect(badges[0].classList.contains('badge-dark')).toBe(true);
    expect(badges[0].classList.contains('badge-sm')).toBe(true);
    expect(host.querySelector('.gn-header-leaf .hdr')?.textContent).toBe('ID');

    rows.value = [{ id: 3, name: 'Cid' }];
    await nextTick();
    expect([...host.querySelectorAll('.gn-cell .badge')].map((b) => b.textContent)).toEqual([
      'Cid',
    ]);

    app.unmount();
    expect(host.querySelector('.badge')).toBeNull();
  });

  it('patches the mounted vnode in place when a pushed value redraws its cell', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    const grid = ref<{ api: { applyTransaction(tx: unknown): unknown } } | null>(null);
    const columns: VueColumnDef<Row>[] = [
      { field: 'name', renderer: (p) => h(Badge, { value: p.value }) },
    ];
    const app = createApp(
      defineComponent({
        setup() {
          return () =>
            h(GridNova, {
              columns: columns as never,
              rowData: [{ id: 1, name: 'Ann' }],
              options: { getRowId: (r: Row) => r.id },
              ref: grid,
            });
        },
      }),
    );
    app.mount(host);
    await nextTick();
    const badge = host.querySelector('.gn-cell .badge')!;
    expect(badge.textContent).toBe('Ann');
    grid.value!.api.applyTransaction({ update: [{ id: 1, name: 'Anna' }] });
    await nextTick();
    expect(host.querySelector('.gn-cell .badge')).toBe(badge);
    expect(badge.textContent).toBe('Anna');
    app.unmount();
  });

  it('mounts a vnode detail panel', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    const comp = ref<{ api: { setDetailOpen(id: number, open: boolean): void } } | null>(null);
    const app = createApp(
      defineComponent({
        setup() {
          return () =>
            h(GridNova, {
              ref: comp,
              columns: [{ field: 'name' }] as never,
              rowData: [{ id: 1, name: 'Ann' }],
              options: {
                getRowId: (r: { id: number }) => r.id,
                detailRenderer: ({ data }: { data: Row }) => h(Badge, { value: data.name }),
              } as never,
            });
        },
      }),
    );
    app.provide('theme', 'dark');
    app.mount(host);
    await nextTick();
    comp.value!.api.setDetailOpen(1, true);
    await nextTick();
    expect(host.querySelector('.gn-detail .badge')?.textContent).toBe('Ann');
    app.unmount();
    expect(host.querySelector('.badge')).toBeNull();
  });
});
