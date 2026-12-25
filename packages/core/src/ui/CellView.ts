import type {
  CellParams,
  CellRendererResult,
  CellStyle,
  MountedContent,
  PresenceUser,
  RichText,
  RowNode,
} from '../types';
import type { Column } from '../model/ColumnModel';
import type { GridCore } from '../core/GridCore';
import type { RowEditAction } from '../editing/CellEditing';
import { isSame } from '../utils/value';
import { isErrorCode } from '../formula/values';
import { missingModule } from '../core/modules';
import { conditionalFormat } from './conditional';
import { textOn } from '../utils/color';
import { el } from './elements';
import { formatWithCode } from '../formula/textformat';
import { addIcon } from './icons';
import { applyFormat } from '../services/FormatService';
import { cellLink, linkable, type CellLink } from '../export/links';
import { cleanRuns, hasLook, isRichText } from '../utils/richText';

const STATUS_TEXT = { added: 'I', changed: 'U', deleted: 'D', normal: '' } as const;
const ROW_ACTION_TEXT = {
  edit: 'rowEditEdit',
  save: 'rowEditSave',
  cancel: 'rowEditCancel',
} as const;
const INDENT = 18;

export function createCell<T>(
  g: GridCore<T>,
  node: RowNode<T>,
  col: Column<T>,
  rowIndex: number,
  colIndex: number,
): HTMLElement {
  const cell = el('div', 'gn-cell');
  cell.dataset.c = String(colIndex);
  cell.dataset.colId = col.colId; // for the page's CSS: [data-col-id="price"]
  cell.setAttribute('role', 'gridcell');
  cell.setAttribute('aria-colindex', String(colIndex + 1));
  cell.style.left = `${col.left}px`;
  cell.style.width = `${col.width}px`;
  fillCell(g, cell, node, col, rowIndex);
  g.editing.decorate(cell, node, col);
  return cell;
}

/** Writes a cell's content and classes. */
export function fillCell<T>(
  g: GridCore<T>,
  cell: HTMLElement,
  node: RowNode<T>,
  col: Column<T>,
  rowIndex: number,
): void {
  const classes = ['gn-cell'];
  if (col === g.columns.displayed.at(-1)) classes.push('gn-cell-end');
  const fmt = col.isData ? g.formats.of(node, col.colId) : undefined;
  const align =
    fmt?.align ??
    col.def.align ??
    (col.type === 'number' ? 'right' : col.type === 'boolean' ? 'center' : undefined);
  if (align) classes.push(`gn-align-${align}`);

  if (node.loading) {
    // a data source row on its way: a grey bar instead of the value
    classes.push('gn-cell-loading');
    const failed = node.parent?.childrenState === 'error';
    if (col.special === 'rownum') fillSpecial(g, cell, node, col, rowIndex, classes);
    else if (failed && col === g.treeColumn) {
      // lazy tree children that did not load: say so, with a way to try again
      classes.push('gn-cell-tree', 'gn-children-error');
      el('span', 'gn-indent', cell).style.width = `${node.level * INDENT}px`;
      el('span', 'gn-toggle gn-toggle-leaf', cell);
      const content = el('span', 'gn-cell-content', cell);
      el('span', 'gn-children-error-text', content).textContent = g.text('childrenLoadError');
      const retry = el('button', 'gn-children-retry', content);
      retry.type = 'button';
      retry.tabIndex = -1; // Enter on the row does the same
      retry.textContent = g.text('childrenRetry');
    } else if ((col.isData || col.special === 'list') && !failed) {
      if (node.parent && col === g.treeColumn) {
        // the loading row of lazy children sits at their level
        el('span', 'gn-indent', cell).style.width = `${node.level * INDENT}px`;
        el('span', 'gn-toggle gn-toggle-leaf', cell);
      }
      el('span', 'gn-skeleton', cell);
    }
    cell.className = classes.join(' ');
    return;
  }

  if (col.special === 'list') {
    fillListItem(g, cell, node, rowIndex, classes);
    cell.className = classes.join(' ');
    return;
  }

  if (col.special) {
    fillSpecial(g, cell, node, col, rowIndex, classes);
    cell.className = classes.join(' ');
    return;
  }

  const isTreeCol = g.hierarchical && col === g.treeColumn;
  const params = g.cellParams(node, col, rowIndex);
  if (col.def.wrapText || col.def.autoHeight) classes.push('gn-cell-wrap');
  if (col.def.rowDrag && !node.group && !node.pinned && g.canDragRows) {
    const handle = el('span', 'gn-row-drag', cell);
    handle.setAttribute('aria-hidden', 'true');
    classes.push('gn-cell-has-drag');
  }
  if (g.details.enabled && col === g.details.toggleColumn && g.details.isMaster(node)) {
    const open = g.details.isOpen(node);
    const toggle = el('span', `gn-toggle gn-detail-toggle ${open ? 'gn-open' : 'gn-closed'}`, cell);
    // the cell tells whether its detail is open; the arrow is only drawn
    toggle.setAttribute('aria-hidden', 'true');
    cell.setAttribute('aria-expanded', String(open));
    addIcon(g, toggle, 'toggle');
  }
  const target = isTreeCol ? addTreeParts(g, cell, node, classes) : cell;

  if (node.group) {
    const grp = node.group;
    if (node.total) classes.push('gn-cell-total');
    // with total rows under the groups, an open group leaves its totals to that row
    const totalsBelow =
      !node.total &&
      node.expanded &&
      g.opts.groupTotalRow === 'bottom' &&
      !(g.server.active && g.pivot.active);
    if (isTreeCol || (node.total && !g.hierarchical && col === g.totalLabelColumn)) {
      el('span', 'gn-group-label', target).textContent = grp.label;
      // a data source may not say how many rows a group has
      if (grp.leafCount >= 0 && !node.total)
        el('span', 'gn-group-count', target).textContent = String(grp.leafCount);
    } else if (col.def.aggregate && grp.aggregates[col.colId] !== undefined && !totalsBelow) {
      const v = grp.aggregates[col.colId];
      target.textContent = col.format(v, { ...params, value: v }, g.opts.locale);
      classes.push('gn-cell-aggregate');
    }
    cell.className = classes.join(' ');
    return;
  }

  const value = params.value;
  if (cellContent(g, target, params, cell)) {
    // elements and HTML have their own heights: center them with flexbox, not line-height
    if (target === cell) classes.push('gn-cell-rich');
    else target.classList.add('gn-content-rich');
  }

  if (g.isEditable(node, col, rowIndex)) classes.push('gn-cell-editable');
  if (node.aggregates && col.colId in node.aggregates) classes.push('gn-cell-aggregate');
  if (col.def.formulas && col.isFormulaText(col.getRaw(node.data))) classes.push('gn-cell-formula');
  if ((col.computed || col.def.formulas) && isErrorCode(value))
    classes.push('gn-cell-formula-error');
  if (node.original && node.state === 'changed' && !isSame(col.getValue(node.original), value)) {
    classes.push('gn-cell-changed');
  }
  // filled cells are reused: set or clear, never only set
  if (g.edits.async.isPending(node, col.colId)) {
    classes.push('gn-cell-validating');
    cell.setAttribute('aria-busy', 'true');
  } else cell.removeAttribute('aria-busy');
  if (g.notes.of(node, col.colId) !== null) classes.push('gn-cell-has-note');
  if (node.conflicts?.[col.colId]) classes.push('gn-cell-conflict');
  presence(g, cell, node, col.colId, classes);
  const err = node.errors?.[col.colId];
  if (err) {
    classes.push('gn-cell-invalid');
    cell.setAttribute('aria-invalid', 'true'); // the message shows as a tooltip
  }
  const extra =
    typeof col.def.cellClass === 'function' ? col.def.cellClass(params) : col.def.cellClass;
  if (extra) classes.push(extra);
  const ruled = conditionalFormat(g, params, classes);
  g.flash.decorate(node, col, classes, cell);
  cell.className = classes.join(' ');
  if (ruled) applyStyle(cell, ruled);
  // the user's own format wins over rules; the column's cellStyle (code) still comes last
  if (fmt) {
    cell.classList.add('gn-cell-formatted');
    applyFormat(cell, fmt);
  }
  const style =
    typeof col.def.cellStyle === 'function' ? col.def.cellStyle(params) : col.def.cellStyle;
  if (style) applyStyle(cell, style);
  if (col.def.ai) g.ai.decorate(cell, node, col);
  for (const hook of g.registry.cellHooks) hook(cell, params);
}

/** The renderer a column gets from its editor when it names none. */
const warned = new Set<string>();
const RICH_RENDERERS = ['rating', 'progress', 'image', 'avatar', 'tags', 'file', 'treeselect'];
function warnRenderer(name: string): void {
  if (!RICH_RENDERERS.includes(name) || warned.has(name)) return;
  warned.add(name);
  console.warn(missingModule('renderers').message);
}

const EDITOR_RENDERERS: Record<string, string> = {
  multiselect: 'tags',
  rating: 'rating',
  file: 'file',
};

/**
 * What a data cell shows, into `target`: the renderer's output, a check box for a boolean, or
 * the formatted value. `owner` keeps the cleanup of mounted content. True for rich content.
 */
export function cellContent<T>(
  g: GridCore<T>,
  target: HTMLElement,
  params: CellParams<T>,
  owner: HTMLElement,
): boolean {
  const col = params.column;
  const own = col.def.renderer;
  const link = !params.node.group ? linkOf(g, params) : null;
  if (link) {
    target.appendChild(linkElement(g, link, own === 'link' ? link.label : null, params));
    return false;
  }
  const editor = typeof col.def.editor === 'string' ? col.def.editor : undefined;
  // without a renderer of their own, the multi select shows chips, the rating stars
  const name =
    typeof own === 'string' ? own : !own && editor ? EDITOR_RENDERERS[editor] : undefined;
  const builtin = name && !g.registry.renderers.has(name) ? g.namedRenderers.get(name) : undefined;
  // a renderer named on the column whose module the grid lacks: the plain value, and a warning
  if (typeof own === 'string' && !builtin && !g.registry.renderers.has(own)) warnRenderer(own);
  const renderer = builtin
    ? (p: CellParams<T>) => builtin(g, p)
    : name
      ? g.registry.renderers.get(name)
      : (col.def.renderer as Exclude<typeof col.def.renderer, string>);
  if (renderer) return appendContent(g, target, renderer(params), owner);
  if (col.type === 'boolean' && !col.def.formatter) {
    target.appendChild(checkbox(g, !!params.value, 'gn-bool', col.header));
    return false;
  }
  // rich text: its runs, unless the column turns values into text of its own
  if (isRichText(params.value) && !col.def.formatter && !col.labelled && !params.node.group) {
    appendRuns(target, params.value);
    return false;
  }
  // a cell's own number format (from an Excel import) before the column's
  const code = params.node.group ? undefined : g.formats.of(params.node, col.colId)?.numberFormat;
  const text = code === undefined ? null : formatWithCode(params.value, code, col.type);
  target.appendChild(
    document.createTextNode(text ?? col.format(params.value, params, g.opts.locale)),
  );
  return false;
}

/**
 * The link a cell shows, when it may show one: a `renderer: 'link'` column, or a formula
 * column (with no renderer of its own) whose cell is a HYPERLINK call.
 */
function linkOf<T>(g: GridCore<T>, params: CellParams<T>): CellLink | null {
  if (!linkable(g, params.column)) return null;
  return cellLink(g.columns, params.column, params.row, params.value);
}

/**
 * A link in a cell. It takes no tab stop (the grid moves focus by cell); a click selects the
 * cell, Ctrl+click or Ctrl+Enter opens it (`beforeLinkOpen`). `label` null: the cell's
 * formatted value, as other cells show it.
 */
function linkElement<T>(
  g: GridCore<T>,
  link: CellLink,
  label: string | null,
  params: CellParams<T>,
): HTMLAnchorElement {
  const a = document.createElement('a');
  a.className = 'gn-link';
  a.href = link.url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.tabIndex = -1;
  a.draggable = false; // a press starts a range drag, not a link drag
  a.title = `${link.url}\n${g.text('linkOpenHint')}`;
  a.textContent =
    label ??
    (isErrorCode(params.value)
      ? String(params.value)
      : params.column.format(params.value, params, g.opts.locale) || link.url);
  return a;
}

/**
 * The runs of a rich text value: plain runs as text nodes, the others as spans whose look is
 * set through the CSSOM (`element.style`), which a strict Content Security Policy allows. The
 * text is never parsed as HTML, and only checked looks (`runLook`) are set.
 */
export function appendRuns(target: HTMLElement, value: RichText): void {
  for (const run of cleanRuns(value)) {
    if (!hasLook(run)) {
      target.appendChild(document.createTextNode(run.text));
      continue;
    }
    const span = el('span', 'gn-run', target);
    span.textContent = run.text;
    const s = span.style;
    if (run.bold) s.fontWeight = '700';
    if (run.italic) s.fontStyle = 'italic';
    const lines = [run.underline && 'underline', run.strike && 'line-through'].filter(Boolean);
    if (lines.length) s.textDecorationLine = lines.join(' ');
    if (run.color) s.color = run.color;
    if (run.fontFamily) s.fontFamily = `"${run.fontFamily}"`;
    if (run.fontSize) s.fontSize = `${run.fontSize}pt`;
  }
}

/** Other people on this cell (outline and name) or on its row (tint), from `setPresence`. */
function presence<T>(
  g: GridCore<T>,
  cell: HTMLElement,
  node: RowNode<T>,
  colId: string,
  classes: string[],
): void {
  const here = g.presence.at(node, colId);
  const row = here.length ? [] : g.presence.onRow(node);
  const first = here[0] ?? row[0];
  if (!first) return;
  cell.style.setProperty('--gn-presence-color', first.color ?? '');
  cell.style.setProperty('--gn-presence-fg', (first.color && textOn(first.color)) || '');
  if (!here.length) {
    classes.push('gn-cell-presence-row');
    return;
  }
  classes.push('gn-cell-presence');
  if (here.some((u) => u.editing)) classes.push('gn-cell-presence-editing');
  const tag = el('span', 'gn-presence-tag', cell);
  tag.textContent = here.map((u) => u.name).join(', ');
  tag.setAttribute('aria-hidden', 'true'); // the tooltip and aria-description say it
  cell.setAttribute('aria-description', presenceText(g, here));
}

/** "Ann, Bob here" / "Ann editing", for the tooltip and screen readers. */
export function presenceText<T>(g: GridCore<T>, users: PresenceUser[]): string {
  const editing = users.filter((u) => u.editing).map((u) => u.name);
  const here = users.filter((u) => !u.editing).map((u) => u.name);
  const parts: string[] = [];
  if (editing.length) parts.push(g.text('presenceEditing', { names: editing.join(', ') }));
  if (here.length) parts.push(g.text('presenceHere', { names: here.join(', ') }));
  return parts.join(' · ');
}

function fillSpecial<T>(
  g: GridCore<T>,
  cell: HTMLElement,
  node: RowNode<T>,
  col: Column<T>,
  rowIndex: number,
  classes: string[],
): void {
  classes.push(`gn-cell-${col.special}`);
  if (col.special === 'check') {
    if (g.opts.rowSelection === 'none' || node.total) return;
    const on = node.group ? node.group.leaves.every((n) => n.selected) : node.selected;
    cell.appendChild(checkbox(g, on, '', g.text('selectRow')));
  } else if (col.special === 'rownum') {
    if (g.opts.enableRangeSelection && !node.pinned) classes.push('gn-select-row');
    // spreadsheet mode numbers rows as formulas address them (data order)
    const sheet = g.sheetBar.options?.rowNumbers ? g.sheetBar.rowIndex(node) : -1;
    const no = sheet >= 0 ? sheet + 1 : g.display.rowNumbers[rowIndex];
    cell.textContent = no ? String(no) : '';
  } else if (col.special === 'status') {
    if (node.group || node.state === 'normal') return;
    const badge = el('span', `gn-status gn-status-${node.state}`, cell);
    badge.textContent = STATUS_TEXT[node.state];
  } else if (col.special === 'expand') {
    // `responsive`: opens the values of the columns hidden for lack of room
    if (node.pinned || !g.details.isMaster(node)) return;
    const open = g.details.isOpen(node);
    const toggle = el(
      'span',
      `gn-detail-toggle gn-expand-toggle ${open ? 'gn-open' : 'gn-closed'}`,
      cell,
    );
    toggle.setAttribute('role', 'button');
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', g.text(open ? 'responsiveCollapse' : 'responsiveExpand'));
    toggle.title = g.text(open ? 'responsiveCollapse' : 'responsiveExpand');
  } else if (col.special === 'actions') {
    if (node.group || node.loading || node.pinned) return;
    const editing = g.editing.rowSession?.node === node;
    if (!editing && !g.columns.displayed.some((c) => g.isEditable(node, c, rowIndex))) return;
    const actions: RowEditAction[] = editing ? ['save', 'cancel'] : ['edit'];
    for (const action of actions) {
      const btn = el('button', `gn-row-action gn-row-action-${action}`, cell);
      btn.type = 'button';
      // the grid keeps the keyboard: Enter, F2 and Escape do the same
      btn.tabIndex = -1;
      btn.dataset.rowAction = action;
      btn.textContent = g.text(ROW_ACTION_TEXT[action]);
    }
  }
}

/** A row as a card (`listView`): the app's renderer, or a group's label and count. */
function fillListItem<T>(
  g: GridCore<T>,
  cell: HTMLElement,
  node: RowNode<T>,
  rowIndex: number,
  classes: string[],
): void {
  classes.push('gn-cell-list');
  // tree and group rows keep their indent and toggle
  const target = g.hierarchical ? addTreeParts(g, cell, node, classes) : cell;
  if (node.group) {
    el('span', 'gn-group-label', target).textContent = node.group.label;
    if (node.group.leafCount >= 0)
      el('span', 'gn-group-count', target).textContent = String(node.group.leafCount);
    return;
  }
  const render = g.opts.listView?.renderer;
  if (render)
    appendContent(g, target, render({ data: node.data, node, rowIndex, api: g.api }), cell);
}

/** Indent + toggle before the content of the tree column. Returns the content span. */
function addTreeParts<T>(
  g: GridCore<T>,
  cell: HTMLElement,
  node: RowNode<T>,
  classes: string[],
): HTMLElement {
  classes.push('gn-cell-tree');
  const indent = el('span', 'gn-indent', cell);
  indent.style.width = `${node.level * INDENT}px`;
  const hasKids = g.canOpen(node);
  const toggle = el('span', `gn-toggle${hasKids ? '' : ' gn-toggle-leaf'}`, cell);
  if (hasKids) {
    toggle.classList.add(node.expanded ? 'gn-open' : 'gn-closed');
    // the row has aria-expanded; the arrow is only drawn
    toggle.setAttribute('aria-hidden', 'true');
    addIcon(g, toggle, 'toggle');
  }
  return el('span', 'gn-cell-content', cell);
}

/**
 * Puts renderer output in an element: a node, `{ html }` markup, `{ mount }` content or
 * plain text. `owner` is the cell that keeps mounted content's cleanup.
 * Returns true for rich content (anything but text).
 */
export function appendContent<T>(
  g: GridCore<T>,
  target: HTMLElement,
  raw: unknown,
  owner: HTMLElement,
): boolean {
  if (raw === false) return false; // `cond && content` in a renderer
  const out = (g.opts.adaptContent ? g.opts.adaptContent(raw) : raw) as CellRendererResult;
  if (out === null || out === undefined) return false;
  if (out instanceof Node) target.appendChild(out);
  else if (typeof out === 'object' && 'mount' in out) {
    const host = el('span', 'gn-mount', target);
    // drawn to update a cell on the page: the content there may take this one (`update`)
    if (g.mounts.pending) g.mounts.pending.push({ host, content: out });
    else mountInto(g, host, out, owner);
  } else if (typeof out === 'object') target.insertAdjacentHTML('beforeend', out.html);
  else {
    target.appendChild(document.createTextNode(String(out)));
    return false;
  }
  return true;
}

/** Mounts content into its host and records it under `owner` (the cell). */
export function mountInto<T>(
  g: GridCore<T>,
  host: HTMLElement,
  content: MountedContent,
  owner: HTMLElement,
): void {
  const cleanup = content.mount(host);
  // content that can be updated is kept track of even without a cleanup
  if (typeof cleanup === 'function' || content.update)
    g.mounts.track(owner, {
      host,
      content,
      cleanup: typeof cleanup === 'function' ? cleanup : undefined,
    });
}

/** Sets inline styles; keys starting with `--` are custom properties. */
export function applyStyle(target: HTMLElement, style: CellStyle): void {
  for (const [k, v] of Object.entries(style)) {
    if (v === undefined || v === null) continue;
    if (k.startsWith('--')) target.style.setProperty(k, String(v));
    else (target.style as unknown as Record<string, string>)[k] = String(v);
  }
}

/** A drawn check box with role checkbox; `label` names it for screen readers. */
export function checkbox<T>(
  g: GridCore<T>,
  checked: boolean,
  extra = '',
  label?: string,
): HTMLElement {
  const box = document.createElement('span');
  box.className = `gn-checkbox${extra ? ` ${extra}` : ''}${checked ? ' gn-checked' : ''}`;
  addIcon(g, box, 'check');
  addIcon(g, box, 'indeterminate');
  box.setAttribute('role', 'checkbox');
  box.setAttribute('aria-checked', String(checked));
  if (label) box.setAttribute('aria-label', label);
  return box;
}

export const TREE_INDENT = INDENT;
