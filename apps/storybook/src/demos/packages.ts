import type { Row } from '../support';

/** The packages of the library, for the Frameworks story. */
export const PACKAGES: Row[] = [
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
