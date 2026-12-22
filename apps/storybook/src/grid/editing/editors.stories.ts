import type { Meta, StoryObj } from '@storybook/html-vite';
import type {
  NumberInputOptions,
  RatingOptions,
  SelectFactory,
  SliderOptions,
  TreeOption,
} from 'gridnova';
import { argsWith, controlsFor, gridArgs, mergeControls } from '../../docs/controls';
import {
  delay,
  makeOrders,
  money,
  mount,
  params,
  PRODUCTS,
  REGIONS,
  STATUSES,
  type Row,
} from '../../support';

// The guide is editors.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Editing/Editors' };
export default meta;

const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('GridOptions', ['nativeControls']),
  controlsFor('NumberInputOptions', ['step', 'decimals'], {
    prefix: 'qty.',
    category: 'Qty: numberInput',
    args: { 'qty.step': 1, 'qty.decimals': 0 },
  }),
  controlsFor('RatingOptions', ['max', 'allowHalf'], {
    prefix: 'rating.',
    category: 'Rating: rating',
    args: { 'rating.max': 5, 'rating.allowHalf': false },
  }),
  controlsFor('SliderOptions', ['step'], {
    prefix: 'done.',
    category: 'Done: slider',
    args: { 'done.step': 5 },
  }),
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    "Change the options in Controls, then edit: Qty takes numbers with that many decimals (Alt+Up / Alt+Down step), Rating has that many stars, Done moves in those steps. nativeControls switches the drop-down and date box to the browser's.",
    [{ nativeControls: true, 'qty.decimals': 2, 'rating.allowHalf': true, 'rating.max': 10 }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        ...gridArgs(args),
        columns: [
          { field: 'code', header: 'Order', width: 120, editable: false },
          {
            field: 'status',
            header: 'Status',
            width: 130,
            type: 'select',
            options: STATUSES,
          },
          { field: 'date', header: 'Date', width: 140, type: 'date' },
          {
            field: 'qty',
            header: 'Qty',
            width: 100,
            type: 'number',
            numberInput: argsWith(args, 'qty.') as NumberInputOptions,
          },
          {
            field: 'rating',
            header: 'Rating',
            width: 160,
            type: 'number',
            editor: 'rating',
            renderer: 'rating',
            rating: argsWith(args, 'rating.') as RatingOptions,
          },
          {
            field: 'done',
            header: 'Done',
            width: 180,
            type: 'number',
            editor: 'slider',
            renderer: 'progress',
            slider: argsWith(args, 'done.') as SliderOptions,
          },
        ],
        rowData: makeOrders(40).map((r, i) => ({ ...r, rating: i % 6, done: (i * 15) % 105 })),
        getRowId: (r) => r.id,
        editable: true,
      });
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    "Each column's type picks its editor: text, a number box (only a number can be typed), the calendar for dates, a drop-down for select, a check box for boolean.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'customer', header: 'Customer (text)', width: 180 },
          {
            field: 'qty',
            header: 'Qty (number)',
            width: 120,
            type: 'number',
            numberInput: { min: 0, decimals: 0 },
          },
          {
            field: 'price',
            header: 'Price (number)',
            width: 130,
            type: 'number',
            numberFormat: money,
          },
          { field: 'date', header: 'Date (date)', width: 140, type: 'date' },
          {
            field: 'status',
            header: 'Status (select)',
            width: 140,
            type: 'select',
            options: STATUSES,
          },
          { field: 'vip', header: 'VIP (boolean)', width: 120, type: 'boolean' },
        ],
        rowData: makeOrders(60),
        getRowId: (r) => r.id,
        editable: true,
      });
    }),
};

export const ComboTextarea: StoryObj = {
  name: 'Combo and textarea',
  parameters: params(
    'Product uses the combo editor: type to narrow the list, arrows and Enter pick. Note uses the textarea editor: Alt+Enter or Shift+Enter adds a line, Enter saves.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120, editable: false },
          { field: 'region', header: 'Region', width: 110, type: 'select', options: REGIONS },
          {
            field: 'product',
            header: 'Product (combo)',
            width: 160,
            type: 'select',
            options: PRODUCTS,
            editor: 'combo',
          },
          {
            field: 'note',
            header: 'Note (textarea)',
            width: 260,
            editor: 'textarea',
            wrapText: true,
          },
        ],
        rowData: makeOrders(40).map((r, i) => ({
          ...r,
          note: i % 3 === 0 ? 'Leave at the gate\nCall before delivery' : '',
        })),
        getRowId: (r) => r.id,
        editable: true,
      });
    }),
};

export const DatesTimes: StoryObj = {
  name: 'Dates and times',
  parameters: params(
    'Ordered opens the calendar (arrows move, PageUp / PageDown change the month, Shift for the year). Pickup adds the time, Stay picks a range of days, Opens takes a typed time, or pick it in its popup: a scrolling column each for the hours, minutes and seconds, a click picks a value, Up / Down or the arrows step a column (the minutes by 5), digits pick by typing. In Pickup and Opens the popup is a draft: OK or Enter puts it in the cell, Escape or a click outside leaves the cell as it was.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const today = new Date();
      const y = today.getFullYear();
      const m = today.getMonth();
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120, editable: false },
          { field: 'ordered', header: 'Ordered (date)', width: 140, type: 'date' },
          {
            field: 'pickup',
            header: 'Pickup (datetime)',
            width: 180,
            type: 'date',
            editor: 'datetime',
          },
          {
            field: 'stay',
            header: 'Stay (daterange)',
            width: 220,
            type: 'date',
            editor: 'daterange',
          },
          {
            field: 'opens',
            header: 'Opens (time)',
            width: 130,
            editor: 'time',
            timeInput: { step: 5, min: '06:00', max: '22:00' },
          },
        ],
        rowData: makeOrders(40).map((r, i) => ({
          ...r,
          ordered: isoDay(new Date(y, m, 1 + (i % 27))),
          pickup: new Date(y, m, 2 + (i % 26), 8 + (i % 9), 30),
          stay:
            i % 4 === 3
              ? null
              : [isoDay(new Date(y, m, 1 + (i % 20))), isoDay(new Date(y, m, 3 + (i % 20)))],
          opens: `${pad(7 + (i % 4))}:${i % 2 ? '30' : '00'}`,
        })),
        getRowId: (r) => r.id,
        editable: true,
      });
    }),
};

const TAGS = [
  { value: 'urgent', label: 'Urgent', color: '#dc2626' },
  { value: 'fragile', label: 'Fragile' },
  { value: 'cold', label: 'Cold chain' },
  { value: 'gift', label: 'Gift' },
  { value: 'bulk', label: 'Bulk' },
];

const PLACES: TreeOption[] = [
  {
    value: 'asia',
    label: 'Asia',
    children: [
      {
        value: 'vn',
        label: 'Vietnam',
        children: [
          { value: 'hn', label: 'Hanoi' },
          { value: 'hcm', label: 'Ho Chi Minh City' },
        ],
      },
      { value: 'jp', label: 'Japan', children: [{ value: 'tyo', label: 'Tokyo' }] },
    ],
  },
  {
    value: 'eu',
    label: 'Europe',
    children: [
      { value: 'de', label: 'Germany', children: [{ value: 'ber', label: 'Berlin' }] },
      { value: 'fr', label: 'France', children: [{ value: 'par', label: 'Paris' }] },
    ],
  },
];
const CITIES = ['hn', 'hcm', 'tyo', 'ber', 'par'];

export const Lists: StoryObj = {
  name: 'Multi select and tree select',
  parameters: params(
    'Labels is a multi select drawn as chips: Space or a click toggles, Backspace removes the last, and new labels can be typed (creatable). Place picks a city from a tree; type to search.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120, editable: false },
          {
            field: 'labels',
            header: 'Labels (multiselect)',
            width: 240,
            type: 'select',
            options: TAGS,
            editor: 'multiselect',
            multiSelect: { creatable: true },
            tags: { max: 2 },
          },
          {
            field: 'place',
            header: 'Place (treeselect)',
            width: 240,
            editor: 'treeselect',
            treeSelect: { tree: PLACES, leafOnly: true, showPath: true },
          },
        ],
        rowData: makeOrders(40).map((r, i) => ({
          ...r,
          labels: TAGS.filter((_, k) => (i + k) % 3 === 0).map((t) => t.value),
          place: CITIES[i % CITIES.length],
        })),
        getRowId: (r) => r.id,
        editable: true,
      });
    }),
};

export const RatingSlider: StoryObj = {
  name: 'Rating and slider',
  parameters: params(
    'Rating: click a star, or type a digit on the cell. Done: a slider in the editor, a progress bar in the cell.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120, editable: false },
          {
            field: 'rating',
            header: 'Rating',
            width: 140,
            type: 'number',
            editor: 'rating',
            renderer: 'rating',
            rating: { max: 5, allowHalf: true },
          },
          {
            field: 'done',
            header: 'Done',
            width: 180,
            type: 'number',
            editor: 'slider',
            renderer: 'progress',
            slider: { min: 0, max: 100, step: 5 },
          },
        ],
        rowData: makeOrders(40).map((r, i) => ({ ...r, rating: i % 6, done: (i * 15) % 105 })),
        getRowId: (r) => r.id,
        editable: true,
      });
    }),
};

export const FileUpload: StoryObj = {
  name: 'File upload',
  parameters: params(
    'The file editor picks a file (at most 5 MB) and uploads it with a progress bar. The upload here is pretend: nothing leaves the page.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120, editable: false },
          { field: 'customer', header: 'Customer', width: 160 },
          {
            field: 'file',
            header: 'Invoice (file)',
            width: 240,
            editor: 'file',
            upload: {
              maxSize: 5 * 1024 * 1024,
              upload: async (file, { signal, onProgress }) => {
                for (let pct = 10; pct <= 100; pct += 10) {
                  await delay(100, signal);
                  onProgress(pct);
                }
                return URL.createObjectURL(file);
              },
            },
          },
        ],
        rowData: makeOrders(30).map((r, i) => ({
          ...r,
          file: i % 3 === 0 ? { name: `invoice-${r.id}.pdf`, size: 48_000 + i * 900 } : null,
        })),
        getRowId: (r) => r.id,
        editable: true,
      });
    }),
};

export const NativeControls: StoryObj = {
  name: 'Browser controls',
  parameters: params(
    "nativeControls: true uses the browser's own select and date box instead of the grid's themed ones.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120, editable: false },
          { field: 'region', header: 'Region', width: 120, type: 'select', options: REGIONS },
          { field: 'status', header: 'Status', width: 130, type: 'select', options: STATUSES },
          { field: 'date', header: 'Date', width: 150, type: 'date' },
          { field: 'qty', header: 'Qty', width: 90, type: 'number' },
        ],
        rowData: makeOrders(40),
        getRowId: (r) => r.id,
        editable: true,
        nativeControls: true,
      });
    }),
};

/** A drop-down of the app's own: here a plain select element with a class of its own. */
const appSelect: SelectFactory = (p) => {
  const el = document.createElement('select');
  el.className = `${p.className ?? ''} sb-app-select`;
  if (p.label) el.setAttribute('aria-label', p.label);
  const fill = (items: typeof p.options) => {
    el.replaceChildren(...items.map((o) => new Option(o.label, o.value)));
  };
  fill(p.options);
  el.value = p.value;
  el.addEventListener('change', () => p.onChange(el.value));
  return {
    el,
    get value() {
      return el.value;
    },
    set value(v: string) {
      el.value = v;
    },
    setOptions: fill,
    focus: () => el.focus(),
  };
};

export const OwnControls: StoryObj = {
  name: 'Your own controls',
  parameters: params(
    "components.select builds every drop-down of the grid (the select editor, the pager, the row form…) with the app's own control. Here it is a plain select element.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120, editable: false },
          { field: 'region', header: 'Region', width: 120, type: 'select', options: REGIONS },
          { field: 'status', header: 'Status', width: 130, type: 'select', options: STATUSES },
          { field: 'qty', header: 'Qty', width: 90, type: 'number' },
        ],
        rowData: makeOrders(40),
        getRowId: (r) => r.id,
        editable: true,
        components: { select: appSelect },
      });
    }),
};
