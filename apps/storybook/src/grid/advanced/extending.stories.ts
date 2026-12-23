import type { Meta, StoryObj } from '@storybook/html-vite';
import type { EditorFactory, GridPlugin } from 'gridnova';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is extending.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Advanced/Extending' };
export default meta;

/** A plugin: a money preset, a badge renderer and a distinct-count aggregate. */
const ordersPlugin: GridPlugin<Row> = {
  name: 'orders-kit',
  init(grid) {
    grid.registerPreset('money', {
      type: 'number',
      numberFormat: { minimumFractionDigits: 2, maximumFractionDigits: 2 },
      width: 110,
    });
    grid.registerRenderer('badge', (p) => {
      const el = document.createElement('span');
      el.textContent = String(p.value ?? '');
      el.style.cssText = 'padding:1px 8px;border-radius:9px;background:#e0e7ff;color:#3730a3';
      return el;
    });
    grid.registerAggregate('distinct', (values) => new Set(values).size);
  },
};

export const Basic: StoryObj = {
  name: 'Plugins',
  parameters: params(
    'A plugin gets the grid when it is created and registers what the columns use by name: Price uses the money preset, Region the badge renderer, Customer the distinct aggregate (the footer counts distinct customers).',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        plugins: [ordersPlugin],
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'customer', header: 'Customer', width: 160, aggregate: 'distinct' },
          { field: 'region', header: 'Region', width: 110, renderer: 'badge' },
          { field: 'qty', header: 'Qty', width: 80, type: 'number', aggregate: 'sum' },
          { field: 'price', header: 'Price', preset: 'money' },
        ],
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
      });
    }),
};

const colorEditor: EditorFactory<Row> = (p) => {
  const el = document.createElement('input');
  el.type = 'color';
  el.className = 'gn-editor';
  el.value = String(p.value ?? '#000000');
  el.addEventListener('change', () => p.commit());
  return { el, focus: () => el.focus(), getValue: () => el.value };
};

export const Editors: StoryObj = {
  name: 'A registered editor',
  parameters: params(
    'registerEditor adds an editor by name: the Colour column uses editor: "color", a native color input. Double-click a Colour cell.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const palette = ['#2563eb', '#16a34a', '#d97706', '#dc2626'];
      const grid = s.grid<Row>({
        columns: [
          ...orderColumns.slice(0, 3),
          {
            field: 'colour',
            header: 'Colour',
            width: 120,
            editor: 'color',
            renderer: (p) => {
              const el = document.createElement('span');
              const swatch = document.createElement('span');
              swatch.style.cssText = `display:inline-block;width:12px;height:12px;margin-inline-end:6px;border-radius:3px;vertical-align:-2px;background:${String(p.value)}`;
              el.append(swatch, String(p.value));
              return el;
            },
          },
        ],
        rowData: makeOrders(50).map((r, i) => ({ ...r, colour: palette[i % palette.length] })),
        getRowId: (r) => r.id,
        editable: true,
      });
      grid.registerEditor('color', colorEditor);
      grid.on('cellValueChanged', (e) =>
        s.log(`cellValueChanged ${String(e.oldValue)} → ${String(e.newValue)}`),
      );
    }),
};

export const Hooks: StoryObj = {
  name: 'Render hooks',
  parameters: params(
    'addHook("cell") runs after each body cell is drawn: prices over 1,500 get a class and a title. addHook("header") runs after each header cell: numeric headers get a "#" prefix in their title. The buttons remove and add the cell hook.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
      });
      const cellHook = () =>
        grid.addHook('cell', (cell, p) => {
          const high = p.column.colId === 'price' && Number(p.value) > 1500;
          cell.classList.toggle('sb-negative', high);
          if (high) cell.title = 'Over 1,500';
          else cell.removeAttribute('title');
        });
      let remove: (() => void) | null = cellHook();
      grid.addHook('header', (cell, column) => {
        if (column.type === 'number') cell.title = `# ${column.header}`;
      });
      s.button(bar, 'Remove cell hook', () => {
        remove?.();
        remove = null;
        grid.refresh();
      });
      s.button(bar, 'Add it again', () => {
        if (!remove) remove = cellHook();
      });
    }),
};

export const Events: StoryObj = {
  name: 'Events',
  parameters: params(
    'on() listens to an event and returns a function that stops listening. The log shows sortChanged, filterChanged and cellClick; the button stops the click listener.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        filterRow: true,
      });
      grid.on('sortChanged', () => s.log(`sortChanged ${JSON.stringify(grid.getSortModel())}`));
      grid.on('filterChanged', () => s.log('filterChanged'));
      const off = grid.on('cellClick', (e) => s.log(`cellClick ${String(e.value)}`));
      s.button(bar, 'Stop logging clicks', () => off());
    }),
};
