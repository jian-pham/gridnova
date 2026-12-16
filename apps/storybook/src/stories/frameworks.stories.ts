import type { Meta, StoryObj } from '@storybook/html-vite';
import { describe, mount, type Row } from '../support';

const meta: Meta = { title: 'Frameworks' };
export default meta;

const PACKAGES: Row[] = [
  {
    id: 'core',
    pkg: 'gridnova',
    what: 'The grid itself, no dependencies. Every story here uses it directly.',
    usage: 'createGrid(el, { columns, rowData })',
  },
  {
    id: 'react',
    pkg: 'gridnova-react',
    what: '<GridNova> component; options as props, events as on… props, JSX in cells through portals.',
    usage: '<GridNova columns={columns} rowData={rows} onCellValueChanged={…} />',
  },
  {
    id: 'vue',
    pkg: 'gridnova-vue',
    what: '<GridNova> component for Vue 3; events as @cell-value-changed, vnodes in cells.',
    usage: '<GridNova :columns="columns" :row-data="rows" @cell-value-changed="…" />',
  },
  {
    id: 'angular',
    pkg: 'gridnova-angular',
    what: '<gn-grid> standalone component; ngCell(Component, inputs) in cells.',
    usage: '<gn-grid [columns]="columns" [rowData]="rows" (cellValueChanged)="…" />',
  },
  {
    id: 'svelte',
    pkg: 'gridnova-svelte',
    what: '<GridNova> component for Svelte 5; cell(Component, props) in cells.',
    usage: '<GridNova {columns} rowData={rows} onCellValueChanged={…} />',
  },
  {
    id: 'element',
    pkg: 'gridnova-element',
    what: '<gridnova-grid> custom element, for any page or framework.',
    usage: 'el.options = { columns, rowData }',
  },
];

export const Wrappers: StoryObj = {
  name: 'Framework wrappers',
  parameters: describe(
    "The stories use the framework-free core (@storybook/html-vite), so they show what every wrapper renders. The wrappers pass options and events through and add components in cells; see each package's README for its API. They have no stories of their own: their behaviour is covered by their unit tests.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>(
        {
          columns: [
            { field: 'pkg', header: 'Package', width: 160, pinned: 'left' },
            { field: 'what', header: 'What', width: 420, wrapText: true, autoHeight: true },
            { field: 'usage', header: 'Usage', flex: 1, minWidth: 280, tooltip: 'overflow' },
          ],
          rowData: PACKAGES,
          getRowId: (r) => r.id,
          ariaLabel: 'Framework packages',
        },
        { height: 300 },
      );
    }),
};
