import type { Column } from '../model/ColumnModel';
import type { GridCore } from '../core/GridCore';
import type { CellFormat, CellFormatPatch, MenuItem, RowNode } from '../types';
import type { RowMoveDirection } from '../services/DataService';
import { sheetOptions } from './SheetBar';

/**
 * The grid's own right-click menu of a cell, for the features that need one (`notes`,
 * `userFormatting`, spreadsheet mode), and of a row's drag handle (`handle`: Move up / down,
 * to top / bottom, the single-pointer way to move rows).
 * Empty when none is on, so the browser's menu shows as before.
 */
export function cellMenuItems<T>(
  g: GridCore<T>,
  node: RowNode<T>,
  col: Column<T>,
  rowIndex = -1,
  handle = false,
): MenuItem[] {
  if (col.special === 'rownum' && rowNumberMenu(g) && rowIndex >= 0)
    return rowNumberItems(g, node, rowIndex);
  if (!col.isData || node.group || node.pinned || node.loading || g.pivot.active) return [];
  const items: MenuItem[] = [];
  const guard = g.protection;
  if (g.opts.notes && guard.allows('allowNotes')) items.push(...noteItems(g, node, col));
  if (g.opts.userFormatting && guard.allows('allowFormatCells')) {
    if (items.length) items.push('separator');
    items.push(...formatItems(g, node, col));
  }
  if (g.smartPaste.enabled) {
    if (items.length) items.push('separator');
    items.push({
      id: 'smartPaste',
      label: g.text('menuSmartPaste'),
      action: () => void g.smartPaste.run(),
    });
  }
  if (sheetOptions(g.opts.spreadsheet)?.cellMenu) {
    const sheet = sheetItems(g, node, col, rowIndex);
    if (items.length && sheet.length) items.push('separator');
    items.push(...sheet);
  }
  const shown = items.length > 0;
  // row drag without a drag: in a menu the grid shows anyway, and on the handle itself
  if ((shown || handle) && rowIndex >= 0) {
    const moves = moveItems(g, rowIndex, g.columns.displayed.indexOf(col));
    if (items.length && moves.length) items.push('separator');
    items.push(...moves);
  }
  // the fill handle's keyboard path, in a menu the grid shows anyway (it never makes one appear)
  if (shown && g.body.fillHandleOn) {
    items.push('separator', {
      id: 'fillSeries',
      label: g.text('menuFillSeries'),
      disabled: !g.edits.canFillSeries(),
      action: () => void g.edits.fillSeries(),
    });
  }
  return items;
}

/**
 * Opens the cell menu of a position, as a right click there does: `cellContextMenu` first (a
 * handler that calls `event.preventDefault()` shows its own), then the built-in items through
 * the `cellMenu` option, at `x`, `y`. True when the grid or a handler took the event; false
 * leaves it to the browser (nothing to show).
 */
export function openCellMenu<T>(
  g: GridCore<T>,
  rowIndex: number,
  colIndex: number,
  event: MouseEvent,
  x = event.clientX,
  y = event.clientY,
): boolean {
  const node = g.display.rows[rowIndex];
  const col = g.columns.displayed[colIndex];
  if (!node || !col) return false;
  g.events.emit('cellContextMenu', { ...g.cellParams(node, col, rowIndex), event });
  if (event.defaultPrevented) return true;
  const items = resolveCellMenu(g, node, col, rowIndex, event);
  if (!items.length) return false;
  event.preventDefault();
  g.editing.commitQuietly();
  g.menu.open(items, x, y);
  return true;
}

/**
 * A right click on the fill handle: "Fill series", the single-pointer way to do what dragging
 * the handle does (WCAG 2.5.7), on the range as selected (Shift+click to set it). True when
 * the menu opened; false leaves the event (not the handle, or the cell menu turned off).
 */
export function openFillHandleMenu<T>(g: GridCore<T>, event: MouseEvent): boolean {
  const target = event.target as Element | null;
  if (!target?.closest?.('.gn-range-handle') || !g.selection.range || !g.body.fillHandleOn)
    return false;
  if (g.opts.cellMenu === false || g.pivot.active) return false;
  event.preventDefault();
  g.editing.commitQuietly();
  g.menu.open(
    [
      {
        id: 'fillSeries',
        label: g.text('menuFillSeries'),
        disabled: !g.edits.canFillSeries(),
        action: () => void g.edits.fillSeries(),
      },
    ],
    event.clientX,
    event.clientY,
  );
  return true;
}

/**
 * Spreadsheet mode: insert and delete columns and rows, merge and unmerge the selected cells,
 * freeze panes at the cell. Changing the sheet needs `editable`; freezing does not.
 */
function sheetItems<T>(
  g: GridCore<T>,
  node: RowNode<T>,
  col: Column<T>,
  rowIndex: number,
): MenuItem[] {
  const items: MenuItem[] = [];
  const svc = g.sheetSvc;
  const guard = g.protection;
  if (g.opts.editable) {
    if (guard.allows('allowInsertColumns'))
      items.push(
        {
          id: 'insertColumnLeft',
          label: g.text('menuInsertColumnLeft'),
          action: () => g.feature('sheet').insertColumn(col.colId, 'left'),
        },
        {
          id: 'insertColumnRight',
          label: g.text('menuInsertColumnRight'),
          action: () => g.feature('sheet').insertColumn(col.colId, 'right'),
        },
      );
    if (guard.allows('allowDeleteColumns'))
      items.push({
        id: 'deleteColumn',
        label: g.text('menuDeleteColumn'),
        action: () => g.feature('sheet').removeColumn(col.colId),
      });
    if (items.length) items.push('separator');
    const colIndex = g.columns.displayed.indexOf(col);
    const range = g.selection.range ?? {
      startRow: rowIndex,
      endRow: rowIndex,
      startCol: colIndex,
      endCol: colIndex,
    };
    if (rowIndex >= 0 && !g.server.active) {
      const inRange = rowIndex >= range.startRow && rowIndex <= range.endRow;
      const rows = rowItems(g, menuRows(g, node, inRange ? range : null));
      if (rows.length) items.push(...rows, 'separator');
    }
    const merged = svc
      .boxes()
      .some(
        (b) =>
          b.r0 <= range.endRow &&
          b.r1 >= range.startRow &&
          b.c0 <= range.endCol &&
          b.c1 >= range.startCol,
      );
    const many = range.startRow !== range.endRow || range.startCol !== range.endCol;
    // a protected sheet neither merges nor unmerges, as in Excel
    if (merged && !guard.active)
      items.push({
        id: 'unmergeCells',
        label: g.text('menuUnmergeCells'),
        action: () => svc.unmerge(range),
      });
    if (many && rowIndex >= 0 && !guard.active)
      items.push({
        id: 'mergeCells',
        label: g.text('menuMergeCells'),
        action: () => svc.merge(range),
      });
  }
  const frozen = svc.freeze;
  if (frozen.rows || frozen.columns)
    items.push({
      id: 'unfreezePanes',
      label: g.text('menuUnfreezePanes'),
      action: () => svc.setFreeze(null),
    });
  else if (rowIndex >= 0)
    items.push({
      id: 'freezePanes',
      label: g.text('menuFreezePanes'),
      action: () => svc.freezeAt(rowIndex, g.columns.displayed.indexOf(col)),
    });
  if (items[items.length - 1] === 'separator') items.pop();
  return items;
}

/** Whether rows move by a drag here: a column has `rowDrag` and the rows are in data order. */
function rowMovesOn<T>(g: GridCore<T>): boolean {
  return g.canMoveRows && g.columns.all.some((c) => c.def.rowDrag);
}

/**
 * Move up / down / to top / to bottom for the row at `rowIndex` (with the selected rows, or
 * the range's rows when the cell at `colIndex` is in it), as Alt+Shift+↑ / ↓ do: the
 * single-pointer alternative to a row drag (WCAG 2.5.7). None where rows cannot move.
 */
function moveItems<T>(g: GridCore<T>, rowIndex: number, colIndex: number): MenuItem[] {
  const node = g.display.rows[rowIndex];
  if (!rowMovesOn(g) || !node || node.group || node.pinned || node.loading) return [];
  const item = (
    id: string,
    label: Parameters<typeof g.text>[0],
    direction: RowMoveDirection,
  ): MenuItem => ({
    id,
    label: g.text(label),
    disabled: !g.data.canMoveRowsAt(rowIndex, colIndex, direction),
    action: () => void g.data.moveRowsAt(rowIndex, colIndex, direction),
  });
  return [
    item('moveRowUp', 'menuMoveRowUp', 'up'),
    item('moveRowDown', 'menuMoveRowDown', 'down'),
    item('moveRowToTop', 'menuMoveRowToTop', 'top'),
    item('moveRowToBottom', 'menuMoveRowToBottom', 'bottom'),
  ];
}

/** Whether the row numbers have a menu: spreadsheet mode with its cell menu. */
export function rowNumberMenu<T>(g: GridCore<T>): boolean {
  return !!sheetOptions(g.opts.spreadsheet)?.cellMenu;
}

/**
 * The rows a row item works on: those of the selected range when the cell is in it (`range`),
 * else the cell's row. Group, pinned and loading rows are left out.
 */
function menuRows<T>(
  g: GridCore<T>,
  node: RowNode<T>,
  range: { startRow: number; endRow: number } | null,
): RowNode<T>[] {
  const rows = range
    ? g.display.rows
        .slice(range.startRow, range.endRow + 1)
        .filter((n) => !n.group && !n.pinned && !n.loading)
    : [node];
  return rows.length ? rows : [node];
}

/**
 * Insert above / below and delete for `rows`: as many rows are inserted as there are, above
 * the first or below the last, as a sheet does. One undo step each.
 */
function rowItems<T>(g: GridCore<T>, rows: RowNode<T>[]): MenuItem[] {
  const count = rows.length;
  const first = rows[0];
  const last = rows[count - 1];
  const many = count > 1;
  const items: MenuItem[] = [];
  if (g.protection.allows('allowInsertRows'))
    items.push(
      {
        id: 'insertRowAbove',
        label: many ? g.text('menuInsertRowsAbove', { count }) : g.text('menuInsertRowAbove'),
        action: () => g.feature('sheet').insertRows(first.id, 'above', count),
      },
      {
        id: 'insertRowBelow',
        label: many ? g.text('menuInsertRowsBelow', { count }) : g.text('menuInsertRowBelow'),
        action: () => g.feature('sheet').insertRows(last.id, 'below', count),
      },
    );
  if (g.protection.allows('allowDeleteRows'))
    items.push({
      id: 'deleteRow',
      label: many ? g.text('menuDeleteRows', { count }) : g.text('menuDeleteRow'),
      action: () => g.feature('sheet').removeRows(rows),
    });
  return items;
}

/**
 * The menu of a row number (spreadsheet mode): insert and delete rows (with `editable`), hide
 * them, and show the hidden ones. It works on the selected rows when the row is among them.
 */
function rowNumberItems<T>(g: GridCore<T>, node: RowNode<T>, rowIndex: number): MenuItem[] {
  if (node.group || node.pinned || node.loading || g.pivot.active) return [];
  const range = g.selection.range;
  const inRange = !!range && rowIndex >= range.startRow && rowIndex <= range.endRow;
  const rows = menuRows(g, node, inRange ? range : null);
  const items: MenuItem[] = [];
  if (g.opts.editable && !g.server.active) {
    const own = rowItems(g, rows);
    if (own.length) items.push(...own, 'separator');
  }
  // the moves take the selected rows when the row is among them, as a cell of the range does
  const moves = moveItems(g, rowIndex, inRange ? range!.startCol : g.firstDataCol());
  if (moves.length) items.push(...moves, 'separator');
  // a protected sheet hides and shows rows only with `allowFormatRows`
  if (!g.protection.allows('allowFormatRows')) {
    if (items[items.length - 1] === 'separator') items.pop();
    return items;
  }
  items.push({
    id: 'hideRows',
    label: rows.length > 1 ? g.text('menuHideRows', { count: rows.length }) : g.text('menuHideRow'),
    action: () => {
      // the range would cover other rows once these are gone
      g.selection.clear();
      g.view.setRowsHidden(
        rows.map((n) => n.id),
        true,
      );
    },
  });
  if (g.view.hiddenRows.size)
    items.push({
      id: 'showRows',
      label: g.text('menuShowRows'),
      action: () => g.view.setRowsHidden(undefined, false),
    });
  return items;
}

/**
 * The items for a right click on a cell: built-in, then passed through the `cellMenu`
 * option.
 */
export function resolveCellMenu<T>(
  g: GridCore<T>,
  node: RowNode<T>,
  col: Column<T>,
  rowIndex: number,
  event: MouseEvent,
): MenuItem[] {
  const option = g.opts.cellMenu;
  if (option === false) return [];
  // a right click on a row's drag handle offers the moves
  const handle = !!col.def.rowDrag && !!(event.target as Element | null)?.closest?.('.gn-row-drag');
  const items = cellMenuItems(g, node, col, rowIndex, handle);
  if (typeof option !== 'function') return items;
  return option({ ...g.cellParams(node, col, rowIndex), event, items }) ?? [];
}

const TEXT_COLORS = [
  '#000000',
  '#dc2626',
  '#ea580c',
  '#ca8a04',
  '#16a34a',
  '#2563eb',
  '#7c3aed',
  '#6b7280',
];
const FILL_COLORS = ['#fee2e2', '#ffedd5', '#fef9c3', '#dcfce7', '#dbeafe', '#ede9fe', '#f3f4f6'];

/** Bold, italic, underline, colors and alignment for the selected range. */
function formatItems<T>(g: GridCore<T>, node: RowNode<T>, col: Column<T>): MenuItem[] {
  const current: CellFormat = g.formats.of(node, col.colId) ?? {};
  const set = (patch: CellFormatPatch | null) => () =>
    g.formats.set(g.formats.selectedCells(), patch, 'edit');
  const opts = typeof g.opts.userFormatting === 'object' ? g.opts.userFormatting : {};
  const colors = (key: 'color' | 'background', list: string[]): MenuItem[] => [
    {
      id: `${key}:none`,
      label: g.text('menuNoColor'),
      checked: !current[key],
      action: set({ [key]: null }),
    },
    ...list.map((c): MenuItem => ({
      id: `${key}:${c}`,
      label: c,
      // a check mark would hide the swatch: the current color is outlined instead
      icon: () => swatch(c),
      className: current[key] === c ? 'gn-menu-current' : undefined,
      action: set({ [key]: c }),
    })),
  ];
  const align = (a: CellFormat['align'] | null, label: Parameters<typeof g.text>[0]): MenuItem => ({
    id: `align:${a ?? 'default'}`,
    label: g.text(label),
    checked: (current.align ?? null) === a,
    action: set({ align: a }),
  });
  return [
    {
      id: 'bold',
      label: g.text('menuBold'),
      hint: 'Ctrl+B',
      checked: !!current.bold,
      action: () => g.formats.toggle('bold'),
    },
    {
      id: 'italic',
      label: g.text('menuItalic'),
      hint: 'Ctrl+I',
      checked: !!current.italic,
      action: () => g.formats.toggle('italic'),
    },
    {
      id: 'underline',
      label: g.text('menuUnderline'),
      hint: 'Ctrl+U',
      checked: !!current.underline,
      action: () => g.formats.toggle('underline'),
    },
    {
      id: 'textColor',
      label: g.text('menuTextColor'),
      items: colors('color', opts.textColors ?? TEXT_COLORS),
    },
    {
      id: 'fillColor',
      label: g.text('menuFillColor'),
      items: colors('background', opts.fillColors ?? FILL_COLORS),
    },
    {
      id: 'align',
      label: g.text('menuAlign'),
      items: [
        align('left', 'menuAlignLeft'),
        align('center', 'menuAlignCenter'),
        align('right', 'menuAlignRight'),
        align(null, 'menuAlignDefault'),
      ],
    },
    { id: 'clearFormats', label: g.text('menuClearFormats'), action: set(null) },
    // with sheet protection in use (`protection`), and only while the sheet is not protected
    ...(g.opts.protection !== undefined && !g.protection.active
      ? [
          {
            id: 'locked',
            label: g.text('menuLockCells'),
            checked: current.locked !== false,
            action: set({ locked: current.locked === false ? null : false }),
          },
        ]
      : []),
  ];
}

function swatch(color: string): Node {
  const s = document.createElement('span');
  s.className = 'gn-swatch';
  s.style.backgroundColor = color;
  return s;
}

function noteItems<T>(g: GridCore<T>, node: RowNode<T>, col: Column<T>): MenuItem[] {
  const note = g.notes.get(node.id, col.colId);
  return [
    {
      id: note ? 'editNote' : 'addNote',
      label: g.text(note ? 'menuEditNote' : 'menuAddNote'),
      hint: 'Shift+F2',
      action: () => g.feature('noteEditor').open(node.id, col.colId),
    },
    {
      id: 'deleteNote',
      label: g.text('menuDeleteNote'),
      disabled: !note,
      action: () => g.notes.set([{ rowId: node.id, colId: col.colId, text: null }], 'edit'),
    },
  ];
}
