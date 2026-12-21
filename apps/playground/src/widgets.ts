/**
 * "Cell widgets" demo: select badges, cells filled with their color, sliders, star ratings,
 * switches, tags, data bars and sparklines. All built from renderers and editors you can copy.
 */
import type { CellEditor, ColumnDef, EditorFactory, GridOptions } from 'gridnova';

type Row = Record<string, any>;

// ------------------------------------------------------------------ data

const PRIORITIES = [
  { value: 'low', label: 'Low', color: '#64748b' },
  { value: 'medium', label: 'Medium', color: '#2563eb' },
  { value: 'high', label: 'High', color: '#d97706' },
  { value: 'urgent', label: 'Urgent', color: '#dc2626' },
];
const STAGES = ['Backlog', 'To do', 'In progress', 'Review', 'Done'];
const COLORS = [
  '#fde68a',
  '#bbf7d0',
  '#bfdbfe',
  '#fbcfe8',
  '#ddd6fe',
  '#fecaca',
  '#1e3a8a',
  '#065f46',
];
const TAGS = ['ui', 'api', 'bug', 'docs', 'perf', 'a11y', 'mobile'];
const TASKS = [
  'Sign-in page',
  'Export to Excel',
  'Dark theme',
  'Search API',
  'Offline mode',
  'Billing',
  'Onboarding',
  'Audit log',
  'Push alerts',
  'Reports',
];

export function makeWidgetRows(n = 300): Row[] {
  let seed = 5;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = <V>(list: V[]) => list[Math.floor(rnd() * list.length)];
  return Array.from({ length: n }, (_, i) => {
    const due = new Date(2026, 11, 1 + Math.floor(rnd() * 45));
    return {
      id: i + 1,
      task: `${pick(TASKS)} #${i + 1}`,
      priority: pick(PRIORITIES).value,
      stage: pick(STAGES),
      color: pick(COLORS),
      progress: Math.round(rnd() * 20) * 5,
      rating: 1 + Math.floor(rnd() * 5),
      active: rnd() > 0.3,
      tags: TAGS.filter(() => rnd() > 0.75),
      budget: Math.round(rnd() * 50) * 1000,
      due: `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, '0')}-${String(due.getDate()).padStart(2, '0')}`,
      burn: Array.from({ length: 10 }, () => Math.round(rnd() * 10)),
    };
  });
}

// ------------------------------------------------------------------ editors

/** A color picker: the browser's own, opened at once. */
const colorEditor: EditorFactory<Row> = (p) => {
  const input = document.createElement('input');
  input.type = 'color';
  input.className = 'gn-editor pg-color-editor';
  const v = String(p.value ?? '');
  input.value = /^#[0-9a-f]{6}$/i.test(v) ? v : '#ffffff';
  input.addEventListener('change', () => p.commit());
  return {
    el: input,
    getValue: () => input.value,
    focus: () => {
      input.focus();
      input.showPicker?.();
    },
  };
};

/** A slider from 0 to 100 in steps of 5, with the value beside it. Enter or a click outside keeps it. */
const sliderEditor: EditorFactory<Row> = (p): CellEditor => {
  const box = document.createElement('div');
  box.className = 'gn-editor pg-slider-editor';
  const range = document.createElement('input');
  range.type = 'range';
  range.min = '0';
  range.max = '100';
  range.step = '5';
  range.value = String(p.value ?? 0);
  const out = document.createElement('span');
  out.textContent = `${range.value}%`;
  range.addEventListener('input', () => (out.textContent = `${range.value}%`));
  box.append(range, out);
  return { el: box, getValue: () => Number(range.value), focus: () => range.focus() };
};

// ------------------------------------------------------------------ helpers

/** Black or white text, whichever reads better on a background color. */
function textOn(hex: string): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return '';
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x, 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.55 ? '#111827' : '#ffffff';
}

const span = (cls: string, text = '') => {
  const s = document.createElement('span');
  s.className = cls;
  s.textContent = text;
  return s;
};

// ------------------------------------------------------------------ columns

export const widgetColumns: ColumnDef<Row>[] = [
  { field: 'task', header: 'Task', width: 170, pinned: 'left' },
  // a select shown as a colored badge; double-click (or type) opens the list
  {
    field: 'priority',
    header: 'Priority',
    width: 120,
    type: 'select',
    options: PRIORITIES,
    renderer: (p) => {
      const opt = PRIORITIES.find((o) => o.value === p.value);
      if (!opt) return '';
      const badge = span('pg-select-badge');
      badge.style.setProperty('--c', opt.color);
      badge.append(span('pg-dot'), opt.label);
      return badge;
    },
  },
  // a long list: the combo editor filters as you type
  {
    field: 'stage',
    header: 'Stage',
    width: 130,
    type: 'select',
    options: STAGES,
    editor: 'combo',
    renderer: (p) => span(`pg-stage pg-stage-${STAGES.indexOf(String(p.value))}`, String(p.value)),
  },
  // the whole cell takes the color; a color picker edits it
  {
    field: 'color',
    header: 'Color',
    width: 110,
    editor: colorEditor,
    cellStyle: (p) => ({ background: String(p.value), color: textOn(String(p.value)) }),
    validator: (v) => (/^#[0-9a-f]{6}$/i.test(String(v)) ? true : 'A color like #a1b2c3'),
  },
  // a slider edits the number; a bar shows it
  {
    field: 'progress',
    header: 'Progress',
    width: 150,
    type: 'number',
    editor: sliderEditor,
    renderer: (p) => {
      const wrap = span('pg-slider-cell');
      const bar = span('pg-progress');
      const fill = span('');
      fill.style.width = `${Number(p.value) || 0}%`;
      bar.append(fill);
      wrap.append(bar, span('pg-progress-text', `${Number(p.value) || 0}%`));
      return wrap;
    },
  },
  // stars you click: the renderer writes the value itself
  {
    field: 'rating',
    header: 'Rating',
    width: 120,
    type: 'number',
    editable: false,
    renderer: (p) => {
      const wrap = span('pg-stars');
      for (let i = 1; i <= 5; i++) {
        const star = span(i <= Number(p.value) ? 'pg-star on' : 'pg-star', '★');
        star.title = `${i} / 5`;
        star.addEventListener('click', () => p.api.setValue(p.node.id, 'rating', i));
        wrap.append(star);
      }
      return wrap;
    },
  },
  // a switch you click
  {
    field: 'active',
    header: 'Active',
    width: 90,
    type: 'boolean',
    editable: false,
    align: 'center',
    renderer: (p) => {
      const sw = document.createElement('button');
      sw.type = 'button';
      sw.className = `pg-switch${p.value ? ' on' : ''}`;
      sw.setAttribute('role', 'switch');
      sw.setAttribute('aria-checked', String(!!p.value));
      sw.setAttribute('aria-label', 'Active');
      sw.addEventListener('click', () => p.api.setValue(p.node.id, 'active', !p.value));
      return sw;
    },
  },
  // a list as chips; typed as "ui, api"
  {
    field: 'tags',
    header: 'Tags',
    width: 180,
    formatter: (v) => (Array.isArray(v) ? v.join(', ') : ''),
    parser: (t) =>
      t
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    renderer: (p) => {
      const wrap = span('pg-tags');
      for (const t of (p.value as string[] | undefined) ?? []) wrap.append(span('pg-tag', t));
      return wrap;
    },
  },
  // built-in data bar
  {
    field: 'budget',
    header: 'Budget',
    width: 130,
    type: 'number',
    renderer: 'bar',
    numberFormat: { style: 'currency', currency: 'USD', maximumFractionDigits: 0 },
    aggregate: 'sum',
  },
  // built-in conditional formats: overdue in red, soon in amber
  {
    field: 'due',
    header: 'Due',
    width: 120,
    type: 'date',
    conditionalFormats: [
      { formula: 'DAYS(due, TODAY()) < 0', className: 'gn-cf-bad', stop: true },
      { formula: 'DAYS(due, TODAY()) <= 7', className: 'gn-cf-warn' },
    ],
  },
  // built-in sparkline
  {
    field: 'burn',
    header: 'Burn-down',
    width: 140,
    renderer: 'sparkline',
    sparkline: { type: 'bar' },
    editable: false,
    sortable: false,
    filter: false,
  },
];

export const widgetsDemo = (): GridOptions<Row> => ({
  columns: widgetColumns,
  rowData: makeWidgetRows(),
  getRowId: (r) => r.id,
  editable: true,
  rowHeight: 40,
  checkboxColumn: true,
});
