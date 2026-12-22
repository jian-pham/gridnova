import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef, Grid, TreeOption, ValidationMode } from 'gridnova';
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
  type Scope,
} from '../support';

// the id keeps the story ids (and the e2e tests' URLs) from before the docs moved
const meta: Meta = { title: 'Showcase/Editing', id: 'editing', tags: ['autodocs'] };
export default meta;

const PORTS: Record<string, { value: string; label: string }[]> = {
  VN: [
    { value: 'HPH', label: 'Hai Phong' },
    { value: 'SGN', label: 'Ho Chi Minh' },
    { value: 'DAD', label: 'Da Nang' },
  ],
  SG: [{ value: 'SIN', label: 'Singapore' }],
  TH: [
    { value: 'BKK', label: 'Bangkok' },
    { value: 'LCH', label: 'Laem Chabang' },
  ],
};
const COUNTRIES = Object.keys(PORTS);
const ACCOUNTS = Array.from({ length: 500 }, (_, i) => ({
  value: i + 1,
  label: `${['Acme', 'Bolt', 'Cargo', 'Delta', 'Eagle', 'Fleet'][i % 6]} ${['Logistics', 'Shipping', 'Freight', 'Trading'][i % 4]} ${i + 1}`,
}));

/**
 * Undo, redo, add, delete, save and discard buttons, the row form and find buttons, and a dirty
 * badge. Call before creating the grid, so the bar sits above it, then pass the grid to the
 * function it returns.
 */
function editToolbar(s: Scope): (grid: Grid<Row>) => void {
  const bar = s.toolbar();
  return (grid) => {
    s.button(bar, 'Undo', () => grid.undo());
    s.button(bar, 'Redo', () => grid.redo());
    s.button(bar, '+ Add row', () =>
      grid.addRows([{ id: Date.now(), code: 'NEW', qty: 2 }], { focus: true }),
    );
    s.button(
      bar,
      '+ Add in form…',
      () => void grid.openRowForm(null, { initial: { id: Date.now(), code: 'NEW', qty: 2 } }),
    );
    s.button(bar, 'Edit focused in form…', () => {
      const f = grid.getFocusedCell();
      if (f) void grid.openRowForm(f.rowId);
      else s.log('click a row first');
    });
    s.button(bar, 'Delete selected', () => grid.deleteRows());
    s.button(bar, 'Replace Phone → Smartphone', () => {
      grid.find('Phone', { wholeCell: true, matchCase: true });
      s.log(`${grid.replace('Smartphone', { all: true })} cells replaced`);
    });
    s.button(bar, 'Save', async () => {
      const r = await grid.save();
      s.log(
        `save → ${JSON.stringify({ ok: r.ok, saved: r.saved, reason: r.reason, errors: r.errors })}`,
      );
    });
    s.button(bar, 'Discard', () => grid.revertChanges());
    const dirty = document.createElement('span');
    bar.appendChild(dirty);
    const update = () => {
      const c = grid.getChanges();
      dirty.textContent = grid.hasChanges()
        ? `${c.added.length} added · ${c.changed.length} changed · ${c.deleted.length} deleted`
        : 'no changes';
    };
    update();
    grid.on('historyChanged', update);
    grid.on('changesCommitted', update);
    grid.on('changesReverted', update);
  };
}

interface EditingArgs {
  editType: 'cell' | 'row' | 'form';
  formColumns: number;
  formGroups: boolean;
  formOnlyField: boolean;
  statusColumn: boolean;
  rowEditActions: boolean;
  validationMode: ValidationMode | 'unset';
  validateRowOnEdit: boolean;
  asyncCheck: boolean;
  latency: number;
  asyncValidationTimeout: number;
  lookupDelay: number;
  fillHandle: boolean;
  undoLimit: number;
  findBar: boolean;
  editEvents: boolean;
}

const cat = (category: string, extra: Record<string, unknown> = {}) => ({
  table: { category },
  ...extra,
});

export const Editing: StoryObj<EditingArgs> = {
  args: {
    editType: 'cell',
    formColumns: 2,
    formGroups: false,
    formOnlyField: false,
    statusColumn: true,
    rowEditActions: true,
    validationMode: 'unset',
    validateRowOnEdit: false,
    asyncCheck: false,
    latency: 800,
    asyncValidationTimeout: 3000,
    lookupDelay: 400,
    fillHandle: true,
    undoLimit: 100,
    findBar: true,
    editEvents: false,
  },
  argTypes: {
    editType: cat('Editing', { control: 'inline-radio', options: ['cell', 'row', 'form'] }),
    formColumns: cat('Row form', { control: { type: 'range', min: 1, max: 4, step: 1 } }),
    formGroups: cat('Row form'),
    formOnlyField: cat('Row form'),
    statusColumn: cat('Editing'),
    rowEditActions: cat('Editing', { if: { arg: 'editType', eq: 'row' } }),
    editEvents: cat('Editing'),
    validationMode: cat('Validation', {
      control: 'inline-radio',
      options: ['unset', 'blocking', 'highlight'],
    }),
    validateRowOnEdit: cat('Validation'),
    asyncCheck: cat('Validation'),
    latency: cat('Validation', {
      control: { type: 'range', min: 0, max: 5000, step: 100 },
      if: { arg: 'asyncCheck' },
    }),
    asyncValidationTimeout: cat('Validation', {
      control: { type: 'range', min: 0, max: 5000, step: 500 },
      if: { arg: 'asyncCheck' },
    }),
    lookupDelay: cat('Validation', { control: { type: 'range', min: 0, max: 2000, step: 100 } }),
    fillHandle: cat('Clipboard & find'),
    undoLimit: cat('Clipboard & find'),
    findBar: cat('Clipboard & find'),
  },
  parameters: params(
    'Enter, F2, typing or a double click edits a cell; the status column shows I / U / D until Save, which waits for running checks and refuses invalid rows. Product uses the combo editor, Note the textarea (Alt+Enter for a new line), Port lists the ports of the row\'s Country (inOptions + dependsOn), Account searches a pretend server as you type. Rules: Customer required; Qty an even number from 1 to 100; Discount ≤ Price; Max qty ≥ Qty (dependsOn); Delivery by ≥ Date. Select a range and Ctrl+C / Ctrl+V (TSV, works with Excel), drag the fill handle, Ctrl+Z / Ctrl+Y; Ctrl+F finds, Ctrl+H replaces, Ctrl+S saves (also inside an editor). The server refuses customers named "error". Switch editType to row for full-row editing, or to form to edit a row in the row form (Enter, F2, typing or a double click; the + Add in form… button adds one): the Row form controls set its fields per line, groups with titles, and a field shown only in the form; the Note field is the column\'s own textarea editor, Port follows Country, and with asyncCheck the form waits for the Ref check before it closes. Turn on asyncCheck for a server check of Ref ("X…" is taken) and editEvents for cancelable events.',
    [
      { editType: 'row', validationMode: 'highlight', validateRowOnEdit: true },
      { asyncCheck: true, latency: 0, editEvents: true, statusColumn: false, findBar: false },
      { editType: 'form', formColumns: 3, formGroups: true, formOnlyField: true, asyncCheck: true },
    ],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const withToolbar = editToolbar(s);
      const refColumn: ColumnDef<Row> = {
        field: 'ref',
        header: 'Ref (unique)',
        width: 120,
        required: true,
        asyncValidator: async (value, _row, { signal }) => {
          await delay(args.latency, signal);
          return String(value).toUpperCase().startsWith('X')
            ? `${String(value)} is already used`
            : true;
        },
      };
      const columns: ColumnDef<Row>[] = [
        { field: 'code', header: 'Order', width: 120, editable: false },
        { field: 'customer', header: 'Customer', width: 160, required: true },
        { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
        {
          field: 'product',
          header: 'Product',
          width: 120,
          type: 'select',
          options: PRODUCTS,
          editor: 'combo',
        },
        {
          field: 'qty',
          header: 'Qty',
          width: 80,
          type: 'number',
          aggregate: 'sum',
          required: true,
          rules: [
            { type: 'min', value: 1 },
            { type: 'max', value: 100 },
            { type: 'custom', fn: (v) => Number(v) % 2 === 0, message: '{column} must be even' },
          ],
        },
        { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
        {
          field: 'discount',
          header: 'Discount',
          type: 'number',
          width: 100,
          rules: [{ type: 'compare', column: 'price', op: '<=' }],
        },
        {
          field: 'max',
          header: 'Max qty',
          type: 'number',
          width: 100,
          dependsOn: ['qty'],
          validator: (v, row) =>
            v == null || v >= row.qty ? true : 'Max qty must be at least Qty',
        },
        { field: 'date', header: 'Date', width: 130, type: 'date' },
        {
          field: 'due',
          header: 'Delivery by',
          type: 'date',
          width: 130,
          rules: [
            {
              type: 'compare',
              column: 'date',
              op: '>=',
              message: 'Delivery by must be on or after Date',
            },
          ],
        },
        { field: 'status', header: 'Status', width: 110, type: 'select', options: STATUSES },
        { field: 'vip', header: 'VIP', width: 70, type: 'boolean' },
        { field: 'country', header: 'Country', type: 'select', options: COUNTRIES, width: 100 },
        {
          field: 'port',
          header: 'Port',
          type: 'select',
          width: 140,
          options: (row) => PORTS[row.country] ?? [],
          dependsOn: ['country'],
          rules: [{ type: 'inOptions' }],
        },
        {
          field: 'accountId',
          header: 'Account',
          width: 200,
          lookup: {
            minLength: 1,
            delay: 200,
            search: async (text, _row, { signal }) => {
              await delay(args.lookupDelay, signal);
              const t = text.toLowerCase();
              return ACCOUNTS.filter((c) => c.label.toLowerCase().includes(t)).slice(0, 20);
            },
            label: (id) => ACCOUNTS[Number(id) - 1]?.label,
          },
        },
        ...(args.asyncCheck ? [refColumn] : []),
        {
          field: 'note',
          header: 'Note',
          width: 200,
          editor: 'textarea',
          wrapText: true,
          form: { span: 2, placeholder: 'Optional' },
        },
        ...(args.formOnlyField
          ? [
              {
                field: 'internalNote',
                header: 'Internal note',
                hidden: true,
                form: { span: 2, placeholder: 'Only in the form' },
              } satisfies ColumnDef<Row>,
            ]
          : []),
      ];
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(300).map((r, i): Row => ({
          ...r,
          qty: r.qty * 2,
          discount: 0,
          max: 100,
          due: r.date,
          country: COUNTRIES[i % 3],
          port: PORTS[COUNTRIES[i % 3]!]![0]!.value,
          accountId: 1 + ((i * 37) % 500),
          ref: `R${r.id}`,
        })),
        getRowId: (r) => r.id,
        editable: true,
        editType: args.editType,
        form:
          args.formColumns !== 2 || args.formGroups
            ? {
                columns: args.formColumns,
                fields: ['customer', 'ref'],
                groups: args.formGroups
                  ? [
                      {
                        title: 'Order',
                        fields: ['customer', 'product', 'qty', 'price', 'discount'],
                      },
                      { title: 'Shipping', fields: ['country', 'port', 'date', 'due', 'status'] },
                      { title: 'Notes', fields: ['note', 'internalNote'], columns: 1 },
                    ]
                  : undefined,
              }
            : undefined,
        rowEditActions: args.editType === 'row' ? args.rowEditActions : undefined,
        statusColumn: args.statusColumn,
        checkboxColumn: true,
        validationMode: args.validationMode === 'unset' ? undefined : args.validationMode,
        validateRowOnEdit: args.validateRowOnEdit || undefined,
        asyncValidationTimeout: args.asyncCheck ? args.asyncValidationTimeout : undefined,
        rowValidator: (r) =>
          String(r.customer).trim().toUpperCase() === 'TEST'
            ? { customer: 'Test customers cannot be saved' }
            : undefined,
        fillHandle: args.fillHandle,
        undoLimit: args.undoLimit,
        findBar: args.findBar,
        fitColumns: false,
        onSave: async ({ rows }) => {
          await delay(300);
          s.log(
            `onSave ${rows.length} rows: ${rows.map((r) => `${r.code}:${r._status}`).join(', ')}`,
          );
          const errors = rows
            .filter((r) => /error/i.test(String(r.customer)))
            .map((r) => ({
              rowId: String(r.id),
              colId: 'customer',
              message: 'The server refused this customer',
            }));
          return { errors };
        },
      });
      withToolbar(grid);

      // Ctrl+S saves, also while a cell is being edited or the find bar has the keyboard
      s.onCleanup(
        grid.registerShortcut(
          'Mod+S',
          () => {
            if (grid.isEditing && !grid.stopEditing()) return; // invalid: stay in the cell
            void grid.save();
          },
          { inEditors: true },
        ),
      );

      if (args.editEvents) {
        s.note(
          'editEvents: beforeEdit cancels editing of shipped orders; beforeCellValueChange upper-cases Customer and drops negative quantities; beforeRowsDelete asks first.',
        );
        grid.on('beforeEdit', (e) => {
          if (e.row.status === 'shipped') {
            e.cancel();
            s.log(`beforeEdit cancelled: ${e.row.code} is shipped`);
          }
        });
        grid.on('beforeCellValueChange', (e) => {
          for (const c of e.changes)
            if (c.colId === 'customer') c.newValue = String(c.newValue ?? '').toUpperCase();
          const before = e.changes.length;
          e.changes = e.changes.filter((c) => !(c.colId === 'qty' && Number(c.newValue) < 0));
          if (e.changes.length < before) s.log('beforeCellValueChange dropped a negative qty');
        });
        grid.on('beforeRowsDelete', (e) => {
          if (!window.confirm(`Delete ${e.nodes.length} rows?`)) e.cancel();
        });
      }

      grid.on('cellValuesChanged', (e) =>
        s.log(`cellValuesChanged (${e.source}) ${e.changes.length} cell(s)`),
      );
      grid.on('validationError', (e) =>
        s.log(`validationError ${e.colId}: ${e.message}${e.rejected ? ' (rejected)' : ''}`),
      );
      grid.on('rowEditStart', (e) => s.log(`rowEditStart ${e.node.id}`));
      grid.on('rowEditStop', (e) =>
        s.log(`rowEditStop ${e.node.id} ${e.cancelled ? 'cancelled' : 'saved'}`),
      );
      grid.on('rowFormSaved', (e) => s.log(`rowFormSaved ${e.node.id}${e.isNew ? ' (new)' : ''}`));
      grid.on('rowFormClose', (e) =>
        s.log(`rowFormClose ${e.row ? JSON.stringify(e.row) : 'cancelled'}`),
      );
      grid.on('copy', (e) => s.log(`copy ${e.cut ? '(cut) ' : ''}${e.text.length} chars`));
      grid.on('paste', (e) => s.log(`paste ${e.changes.length} cells`));
      grid.on('fill', (e) => s.log(`fill ${e.changes.length} cells`));
      grid.on('saveStart', () => s.log('saveStart'));
    }),
};

interface ControlsArgs {
  nativeControls: boolean | 'touch';
  editType: 'cell' | 'row';
  editable: boolean;
  treeMultiple: boolean;
  treeShowPath: boolean;
  tagsMax: number;
  ratingHalf: boolean;
  slowUpload: boolean;
}

const TAGS = [
  { value: 'urgent', label: 'Urgent', color: '#dc2626' },
  { value: 'fragile', label: 'Fragile' },
  { value: 'cold', label: 'Cold chain' },
  { value: 'gift', label: 'Gift' },
  { value: 'bulk', label: 'Bulk' },
  { value: 'export', label: 'Export' },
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
          { value: 'dn', label: 'Da Nang' },
        ],
      },
      {
        value: 'jp',
        label: 'Japan',
        children: [
          { value: 'tyo', label: 'Tokyo' },
          { value: 'osa', label: 'Osaka' },
        ],
      },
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
const CITIES = ['hn', 'hcm', 'dn', 'tyo', 'osa', 'ber', 'par'];
const PEOPLE = ['Mai Anh', 'Kenji Sato', 'Lena Vogel', 'Paul Martin', 'Linh Tran', 'Ana Ruiz'];
const HUES = ['#2563eb', '#16a34a', '#ea580c', '#9333ea', '#0891b2', '#ca8a04'];

/** A small picture of a product, drawn here: the story makes no requests. */
function productPicture(i: number): string {
  const c = HUES[i % HUES.length]!;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="6" fill="${c}"/><rect x="10" y="12" width="20" height="16" rx="2" fill="#fff" opacity=".85"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const Controls: StoryObj<ControlsArgs> = {
  args: {
    nativeControls: false,
    editType: 'cell',
    editable: true,
    treeMultiple: false,
    treeShowPath: true,
    tagsMax: 2,
    ratingHalf: false,
    slowUpload: true,
  },
  argTypes: {
    nativeControls: cat('Controls', { control: 'inline-radio', options: [false, true, 'touch'] }),
    editType: cat('Controls', { control: 'inline-radio', options: ['cell', 'row'] }),
    editable: cat('Controls'),
    treeMultiple: cat('Tree select'),
    treeShowPath: cat('Tree select'),
    tagsMax: cat('Tags', { control: { type: 'number', min: 1, max: 6 } }),
    ratingHalf: cat('Rating'),
    slowUpload: cat('File'),
  },
  parameters: params(
    "The grid's own controls, in one table. Qty and Price take only a number (the locale's decimal separator; Alt+↑/↓ steps). Ordered opens the calendar (type a date or pick one: arrows, PageUp/PageDown for months, Shift for years); Pickup adds the time; Stay picks a range of days. Opens takes a typed time of day, or set it in its popup: arrows over and under the hours, minutes and seconds (Down goes into the boxes, where digits move on and Up/Down step, the minutes by 5). Labels is a multi select drawn as chips (Space or a click toggles, Backspace removes the last). Place picks from a tree (type to search). Rating: click a star, or type a digit on the cell. Done: a slider in the editor, a progress bar in the cell. Picture and Owner show an image and an avatar; File uploads (pretend) with a progress bar. Turn on nativeControls for the browser's own controls.",
    [{ nativeControls: true }, { editType: 'row', treeMultiple: true }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const today = new Date();
      const columns: ColumnDef<Row>[] = [
        { field: 'code', header: 'Code', width: 110, editable: false },
        {
          field: 'qty',
          header: 'Qty',
          type: 'number',
          width: 80,
          numberInput: { min: 0, decimals: 0 },
        },
        {
          field: 'price',
          header: 'Price',
          type: 'number',
          width: 100,
          numberFormat: { minimumFractionDigits: 2, maximumFractionDigits: 2 },
        },
        { field: 'ordered', header: 'Ordered', type: 'date', width: 120 },
        { field: 'pickup', header: 'Pickup', type: 'date', editor: 'datetime', width: 160 },
        { field: 'stay', header: 'Stay', editor: 'daterange', type: 'date', width: 200 },
        {
          field: 'opens',
          header: 'Opens',
          editor: 'time',
          timeInput: { step: 5 },
          width: 110,
        },
        {
          field: 'labels',
          header: 'Labels',
          type: 'select',
          options: TAGS,
          editor: 'multiselect',
          multiSelect: { creatable: true },
          tags: { max: args.tagsMax },
          width: 200,
        },
        {
          field: 'place',
          header: 'Place',
          editor: 'treeselect',
          treeSelect: {
            tree: PLACES,
            leafOnly: !args.treeMultiple,
            multiple: args.treeMultiple,
            showPath: args.treeShowPath,
          },
          width: 220,
        },
        {
          field: 'rating',
          header: 'Rating',
          type: 'number',
          editor: 'rating',
          rating: { allowHalf: args.ratingHalf },
          width: 120,
        },
        {
          field: 'done',
          header: 'Done',
          type: 'number',
          renderer: 'progress',
          editor: 'slider',
          slider: { min: 0, max: 100, step: 5 },
          width: 140,
        },
        {
          field: 'picture',
          header: 'Picture',
          renderer: 'image',
          image: { height: 26, radius: 4 },
          editable: false,
          width: 80,
        },
        {
          field: 'owner',
          header: 'Owner',
          renderer: 'avatar',
          type: 'select',
          options: PEOPLE.map((p) => ({ value: p, label: p })),
          width: 160,
        },
        {
          field: 'file',
          header: 'File',
          editor: 'file',
          upload: {
            maxSize: 5 * 1024 * 1024,
            upload: args.slowUpload
              ? async (file, { signal, onProgress }) => {
                  for (let pct = 10; pct <= 100; pct += 10) {
                    await delay(120, signal);
                    onProgress(pct);
                  }
                  return URL.createObjectURL(file);
                }
              : undefined,
          },
          width: 180,
        },
      ];
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(60).map((r, i): Row => ({
          ...r,
          ordered: isoDay(new Date(today.getFullYear(), today.getMonth(), 1 + (i % 27))),
          pickup: new Date(today.getFullYear(), today.getMonth(), 2 + (i % 26), 8 + (i % 9), 30),
          stay:
            i % 4 === 3
              ? null
              : [
                  isoDay(new Date(today.getFullYear(), today.getMonth(), 1 + (i % 20))),
                  isoDay(new Date(today.getFullYear(), today.getMonth(), 3 + (i % 20))),
                ],
          opens:
            i % 5 === 4 ? null : `${String(7 + (i % 4)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`,
          labels: TAGS.filter((_, k) => (i + k) % 3 === 0).map((t) => t.value),
          place: args.treeMultiple ? [CITIES[i % CITIES.length]] : CITIES[i % CITIES.length],
          rating: i % 6,
          done: (i * 15) % 105,
          picture: productPicture(i),
          owner: PEOPLE[i % PEOPLE.length],
          file: i % 3 === 0 ? { name: `invoice-${r.id}.pdf`, size: 48_000 + i * 900 } : null,
        })),
        getRowId: (r) => r.id,
        editable: args.editable,
        editType: args.editType,
        nativeControls: args.nativeControls,
        fitColumns: false,
      });
      grid.on('cellValuesChanged', (e) =>
        s.log(
          e.changes
            .map((c) => `${c.colId}: ${JSON.stringify(c.oldValue)} → ${JSON.stringify(c.newValue)}`)
            .join('; '),
        ),
      );
    }),
};
