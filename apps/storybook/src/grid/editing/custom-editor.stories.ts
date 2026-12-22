import type { Meta, StoryObj } from '@storybook/html-vite';
import type { EditorFactory } from 'gridnova';
import { makeOrders, mount, params, STATUSES, type Row } from '../../support';

// The guide is custom-editor.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Editing/Custom editor' };
export default meta;

const COLORS = ['#2563eb', '#16a34a', '#ea580c', '#9333ea', '#0891b2'];

/** The browser's color picker as a cell editor. */
const colorEditor: EditorFactory = (p) => {
  const el = document.createElement('input');
  el.type = 'color';
  el.className = 'gn-editor';
  el.value = String(p.value ?? '#000000');
  return { el, focus: () => el.focus(), getValue: () => el.value };
};

/** A swatch of the cell's color, with its code. */
const swatch = (p: { value: unknown }) => {
  const el = document.createElement('span');
  const dot = document.createElement('span');
  dot.style.cssText = `display:inline-block;width:12px;height:12px;border-radius:3px;margin-inline-end:6px;vertical-align:middle;background:${String(p.value)}`;
  el.append(dot, String(p.value ?? ''));
  return el;
};

export const Basic: StoryObj = {
  parameters: params(
    "Color is edited with the browser's color picker: an editor is a function that returns an element, how to focus it and how to read its value.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 130, editable: false },
          { field: 'customer', header: 'Customer', width: 170 },
          { field: 'color', header: 'Color', width: 140, editor: colorEditor, renderer: swatch },
        ],
        rowData: makeOrders(40).map((r, i) => ({ ...r, color: COLORS[i % COLORS.length] })),
        getRowId: (r) => r.id,
        editable: true,
      });
    }),
};

/** Buttons for each status: a click picks it and closes the editor at once. */
const statusButtons: EditorFactory = (p) => {
  const el = document.createElement('div');
  el.className = 'gn-editor';
  el.style.display = 'flex';
  el.style.gap = '2px';
  let value = p.value;
  const buttons = STATUSES.map((o) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = o.label;
    b.setAttribute('aria-pressed', String(o.value === value));
    b.addEventListener('click', () => {
      value = o.value;
      p.commit();
    });
    el.appendChild(b);
    return b;
  });
  return { el, focus: () => buttons[0]?.focus(), getValue: () => value };
};

export const CommitEarly: StoryObj = {
  name: 'Close from the editor',
  parameters: params(
    'Status is edited with one button per choice. A click calls p.commit(), which saves and closes the editor; Escape still cancels.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 130, editable: false },
          { field: 'customer', header: 'Customer', width: 170 },
          {
            field: 'status',
            header: 'Status',
            width: 320,
            type: 'select',
            options: STATUSES,
            editor: statusButtons,
          },
        ],
        rowData: makeOrders(40),
        getRowId: (r) => r.id,
        editable: true,
      });
    }),
};

/** A number with − and + buttons. */
const stepper: EditorFactory = (p) => {
  const el = document.createElement('div');
  el.className = 'gn-editor';
  el.style.display = 'flex';
  const box = document.createElement('input');
  box.value = String(p.value ?? 0);
  box.style.width = '4em';
  const step = (d: number) => {
    box.value = String((Number(box.value) || 0) + d);
    box.focus();
  };
  const minus = document.createElement('button');
  minus.type = 'button';
  minus.textContent = '−';
  minus.addEventListener('click', () => step(-1));
  const plus = document.createElement('button');
  plus.type = 'button';
  plus.textContent = '+';
  plus.addEventListener('click', () => step(1));
  el.append(minus, box, plus);
  return { el, focus: () => box.focus(), getValue: () => Number(box.value) || 0 };
};

export const Registered: StoryObj = {
  name: 'Register by name',
  parameters: params(
    "registerEditor('stepper', factory) gives the editor a name; Qty picks it with editor: 'stepper'.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 130, editable: false },
          { field: 'product', header: 'Product', width: 140 },
          { field: 'qty', header: 'Qty', width: 140, type: 'number', editor: 'stepper' },
        ],
        rowData: makeOrders(40),
        getRowId: (r) => r.id,
        editable: true,
      });
      grid.registerEditor('stepper', stepper);
    }),
};
