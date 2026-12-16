/**
 * "Events" demo: a live log of every grid event, and rules built on the cancelable
 * `before…` events that you can switch on and off.
 */
import { GRID_EVENTS, type Grid, type GridEventName, type GridEvents } from 'gridnova';

type Row = Record<string, any>;
type AnyEvent = GridEvents<Row>[GridEventName];

/** Event groups, for the filter chips. */
const GROUPS: Record<string, GridEventName[]> = {
  Header: [
    'headerClick',
    'headerDoubleClick',
    'headerContextMenu',
    'headerGroupClick',
    'headerGroupContextMenu',
    'menuItemClick',
  ],
  Cells: ['cellClick', 'cellDoubleClick', 'cellContextMenu', 'cellKeyDown'],
  Values: ['beforeCellValueChange', 'cellValueChanged', 'cellValuesChanged'],
  Editing: ['beforeEdit', 'editStart', 'editStop', 'validationError'],
  Clipboard: ['copy', 'beforePaste', 'paste', 'beforeFill', 'fill'],
  Rows: [
    'beforeRowsAdd',
    'rowsAdded',
    'beforeRowsDelete',
    'rowsDeleted',
    'rowsRestored',
    'rowDataChanged',
    'changesCommitted',
    'changesReverted',
    'historyChanged',
    'beforeSave',
    'saveStart',
    'saveEnd',
    'rowFormOpen',
    'rowFormClose',
  ],
  Selection: ['selectionChanged', 'rangeChanged', 'focusChanged'],
  View: [
    'beforeSort',
    'sortChanged',
    'beforeFilter',
    'filterChanged',
    'groupByChanged',
    'rowToggled',
    'allRowsToggled',
    'scroll',
    'viewportChanged',
  ],
  Columns: [
    'columnsChanged',
    'beforeColumnMove',
    'columnMoved',
    'columnResized',
    'columnPinned',
    'columnVisible',
  ],
  Lifecycle: ['ready', 'destroy', 'stateChanged'],
};

/** Events that fire many times a second: hidden unless asked for. */
const FREQUENT = new Set<GridEventName>([
  'scroll',
  'viewportChanged',
  'stateChanged',
  'focusChanged',
  'rangeChanged',
  'cellKeyDown',
  'cellValueChanged',
]);

/** Rules built on cancelable events; each can be switched on in the panel. */
const RULES = [
  { id: 'readonlyShipped', label: 'Shipped orders are read-only', event: 'beforeEdit' },
  { id: 'upperName', label: 'Customer names in UPPER CASE', event: 'beforeCellValueChange' },
  { id: 'minQty', label: 'Qty at least 1 (others are dropped)', event: 'beforeCellValueChange' },
  { id: 'confirmDelete', label: 'Ask before deleting rows', event: 'beforeRowsDelete' },
  { id: 'lockOrder', label: 'The Order column cannot move', event: 'beforeColumnMove' },
  { id: 'noSortNote', label: 'No sorting by Note', event: 'beforeSort' },
  { id: 'trimPaste', label: 'Trim spaces from pasted text', event: 'beforePaste' },
] as const;

type RuleId = (typeof RULES)[number]['id'];

const short = (v: unknown) => {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s === undefined ? 'undefined' : s.length > 40 ? `${s.slice(0, 40)}…` : s;
};
const range = (r: { startRow: number; endRow: number; startCol: number; endCol: number } | null) =>
  r ? `r${r.startRow}–${r.endRow} c${r.startCol}–${r.endCol}` : 'none';

/** One line about the payload, per event. */
function describe(e: any): string {
  switch (e.type as GridEventName) {
    case 'cellClick':
    case 'cellDoubleClick':
    case 'cellContextMenu':
    case 'beforeEdit':
      return `row ${e.rowIndex} · ${e.column.colId} = ${short(e.value)}`;
    case 'cellKeyDown':
      return `${e.event.key} on row ${e.rowIndex} · ${e.column.colId}`;
    case 'headerClick':
    case 'headerDoubleClick':
    case 'headerContextMenu':
      return e.column.colId;
    case 'headerGroupClick':
    case 'headerGroupContextMenu':
      return `${e.group.header} → ${e.columns.map((c: any) => c.colId).join(', ')}`;
    case 'menuItemClick':
      return e.item.id ?? e.item.label;
    case 'beforeCellValueChange':
    case 'cellValuesChanged':
    case 'paste':
    case 'fill':
      return `${e.changes.length} cell(s)${e.source ? ` · ${e.source}` : ''}${
        e.changes[0]
          ? ` · ${e.changes[0].colId}: ${short(e.changes[0].oldValue)} → ${short(e.changes[0].newValue)}`
          : ''
      }`;
    case 'cellValueChanged':
      return `${e.colId}: ${short(e.oldValue)} → ${short(e.newValue)} · ${e.source}`;
    case 'editStart':
    case 'editStop':
      return `${e.node.id} · ${e.colId}${e.cancelled ? ' (cancelled)' : ''}`;
    case 'validationError':
      return `${e.colId}: ${e.message}`;
    case 'copy':
      return `${range(e.range)}${e.cut ? ' (cut)' : ''}`;
    case 'beforePaste':
      return `${e.data.length} line(s) at ${range(e.range)}`;
    case 'beforeFill':
      return `${range(e.source)} → ${range(e.target)}${e.invert ? ' (Ctrl)' : ''}`;
    case 'beforeRowsAdd':
      return `${e.rows.length} row(s)`;
    case 'rowsAdded':
    case 'beforeRowsDelete':
    case 'rowsDeleted':
    case 'rowsRestored':
      return `${e.nodes.length} row(s): ${short(e.nodes.map((n: any) => n.id))}`;
    case 'rowDataChanged':
      return `${e.rowCount} rows`;
    case 'historyChanged':
      return `undo ${e.canUndo ? 'on' : 'off'} · redo ${e.canRedo ? 'on' : 'off'}`;
    case 'beforeSave':
    case 'saveStart':
      return `${e.payload.rows.length} row(s)`;
    case 'saveEnd':
      return e.result.ok ? `saved ${e.result.saved}` : `not saved (${e.result.reason})`;
    case 'rowFormOpen':
      return e.node ? `edit ${e.node.id}` : 'add';
    case 'rowFormClose':
      return e.row ? 'saved' : 'cancelled';
    case 'selectionChanged':
      return `${e.selected.length} selected`;
    case 'rangeChanged':
      return range(e.range);
    case 'focusChanged':
      return e.position ? `row ${e.position.rowIndex} · col ${e.position.colIndex}` : 'none';
    case 'beforeSort':
    case 'sortChanged':
      return e.sort.map((s: any) => `${s.colId} ${s.dir}`).join(', ') || 'none';
    case 'beforeFilter':
    case 'filterChanged':
      return `${Object.keys(e.filter).join(', ') || 'no column filter'}${e.quickFilter ? ` · "${e.quickFilter}"` : ''}`;
    case 'groupByChanged':
      return e.groupBy.join(', ') || 'none';
    case 'rowToggled':
      return `${e.node.id} ${e.expanded ? 'open' : 'closed'}`;
    case 'allRowsToggled':
      return e.expanded ? 'all open' : 'all closed';
    case 'scroll':
      return `top ${Math.round(e.top)} · left ${Math.round(e.left)}`;
    case 'stateChanged':
      return `${Object.keys(e.state).length} parts, ${JSON.stringify(e.state).length} bytes`;
    case 'viewportChanged':
      return `rows ${e.firstRow}–${e.lastRow} of ${e.rowCount}`;
    case 'columnsChanged':
      return `${e.columns.length} columns`;
    case 'beforeColumnMove':
    case 'columnMoved':
      return `${e.colId} → ${e.toIndex}`;
    case 'columnResized':
      return `${e.colId} → ${e.width}px`;
    case 'columnPinned':
      return `${e.colId} → ${e.pinned ?? 'unpinned'}`;
    case 'columnVisible':
      return `${e.colId} ${e.visible ? 'shown' : 'hidden'}`;
    default:
      return '';
  }
}

/** Builds the side panel for a grid. Returns a function that removes it. */
export function mountEventPanel(grid: Grid<Row>, parent: HTMLElement): () => void {
  const panel = document.createElement('aside');
  panel.className = 'pg-events';
  panel.innerHTML = `
    <section>
      <h3>Rules <small>cancelable <code>before…</code> events</small></h3>
      <div class="pg-rules"></div>
    </section>
    <section class="pg-log-head">
      <h3>Events <small class="pg-count"></small></h3>
      <label class="switch"><input type="checkbox" class="pg-frequent" /> frequent</label>
      <button class="pg-clear">Clear</button>
    </section>
    <div class="pg-chips"></div>
    <ol class="pg-feed"></ol>`;
  parent.appendChild(panel);

  const on = new Set<RuleId>(['readonlyShipped', 'lockOrder']);
  const rules = panel.querySelector('.pg-rules')!;
  for (const r of RULES) {
    const label = document.createElement('label');
    label.className = 'pg-rule';
    label.innerHTML = `<input type="checkbox" ${on.has(r.id) ? 'checked' : ''} /> <span>${r.label}</span> <code>${r.event}</code>`;
    label.querySelector('input')!.addEventListener('change', (e) => {
      if ((e.target as HTMLInputElement).checked) on.add(r.id);
      else on.delete(r.id);
    });
    rules.appendChild(label);
  }

  const shown = new Set(Object.keys(GROUPS));
  const chips = panel.querySelector('.pg-chips')!;
  for (const name of Object.keys(GROUPS)) {
    const chip = document.createElement('button');
    chip.className = 'pg-chip on';
    chip.textContent = name;
    chip.addEventListener('click', () => {
      if (shown.has(name)) shown.delete(name);
      else shown.add(name);
      chip.classList.toggle('on', shown.has(name));
    });
    chips.appendChild(chip);
  }
  const groupOf = new Map<GridEventName, string>();
  for (const [g, names] of Object.entries(GROUPS)) for (const n of names) groupOf.set(n, g);

  const frequent = panel.querySelector<HTMLInputElement>('.pg-frequent')!;
  const feed = panel.querySelector('.pg-feed')!;
  const count = panel.querySelector('.pg-count')!;
  let total = 0;
  panel.querySelector('.pg-clear')!.addEventListener('click', () => {
    feed.replaceChildren();
    total = 0;
    count.textContent = '';
  });

  const add = (e: AnyEvent) => {
    const group = groupOf.get(e.type) ?? 'Other';
    if (!shown.has(group) || (FREQUENT.has(e.type) && !frequent.checked)) return;
    total++;
    count.textContent = String(total);
    const li = document.createElement('li');
    const cancelled = 'cancelled' in e && e.cancelled;
    li.className = `pg-ev${e.type.startsWith('before') ? ' pg-ev-before' : ''}${cancelled ? ' pg-ev-cancelled' : ''}`;
    li.innerHTML = `<b></b><span class="pg-origin"></span><span class="pg-desc"></span>`;
    li.querySelector('b')!.textContent = e.type;
    li.querySelector('.pg-origin')!.textContent = e.origin;
    li.querySelector('.pg-desc')!.textContent = (cancelled ? 'cancelled · ' : '') + describe(e);
    feed.prepend(li);
    while (feed.childElementCount > 300) feed.lastElementChild!.remove();
  };

  // the rules: handlers on cancelable events
  const offs = [
    grid.on('beforeEdit', (e) => {
      if (on.has('readonlyShipped') && e.row.status === 'shipped') e.cancel();
    }),
    grid.on('beforeCellValueChange', (e) => {
      for (const c of e.changes) {
        if (on.has('upperName') && c.colId === 'customer')
          c.newValue = String(c.newValue ?? '').toUpperCase();
      }
      if (on.has('minQty'))
        e.changes = e.changes.filter((c) => c.colId !== 'qty' || Number(c.newValue) >= 1);
    }),
    grid.on('beforeRowsDelete', (e) => {
      if (on.has('confirmDelete') && !confirm(`Delete ${e.nodes.length} row(s)?`)) e.cancel();
    }),
    grid.on('beforeColumnMove', (e) => {
      if (on.has('lockOrder') && e.colId === 'code') e.cancel();
    }),
    grid.on('beforeSort', (e) => {
      if (on.has('noSortNote') && e.sort.some((s) => s.colId === 'note')) e.cancel();
    }),
    grid.on('beforePaste', (e) => {
      if (on.has('trimPaste')) e.data = e.data.map((line) => line.map((t) => t.trim()));
    }),
  ];
  // the log listens last, so it sees whether a rule cancelled
  for (const name of GRID_EVENTS) offs.push(grid.on(name, add as (e: unknown) => void));

  return () => {
    offs.forEach((off) => off());
    panel.remove();
  };
}
