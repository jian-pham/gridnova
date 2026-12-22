// The spreadsheet's items in the cell menu and the row number menu (ui/cellMenu.ts asks for
// them through the sheet module's service): insert and delete columns and rows, merge, freeze
// panes, hide and show rows.
import type { Column } from '../../model/ColumnModel';
import type { GridCore } from '../../core/GridCore';
import type { MenuItem, RowNode } from '../../types';
import { moveItems } from '../../ui/cellMenu';

/**
 * Spreadsheet mode: insert and delete columns and rows, merge and unmerge the selected cells,
 * freeze panes at the cell. Changing the sheet needs `editable`; freezing does not.
 */
export function sheetItems<T>(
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
export function rowNumberItems<T>(g: GridCore<T>, node: RowNode<T>, rowIndex: number): MenuItem[] {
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
