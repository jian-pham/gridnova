import type { Column } from '../model/ColumnModel';
import type { GridCore } from '../core/GridCore';
import type { MenuItem, RowNode } from '../types';

/**
 * The grid's own right-click menu of a cell, for the features that need one (`notes`).
 * Empty when none is on, so the browser's menu shows as before.
 */
export function cellMenuItems<T>(g: GridCore<T>, node: RowNode<T>, col: Column<T>): MenuItem[] {
  if (!col.isData || node.group || node.pinned || node.loading || g.pivot.active) return [];
  const items: MenuItem[] = [];
  if (g.opts.notes) items.push(...noteItems(g, node, col));
  return items;
}

function noteItems<T>(g: GridCore<T>, node: RowNode<T>, col: Column<T>): MenuItem[] {
  const note = g.notes.get(node.id, col.colId);
  return [
    {
      id: note ? 'editNote' : 'addNote',
      label: g.text(note ? 'menuEditNote' : 'menuAddNote'),
      hint: 'Shift+F2',
      action: () => g.noteEditor.open(node.id, col.colId),
    },
    {
      id: 'deleteNote',
      label: g.text('menuDeleteNote'),
      disabled: !note,
      action: () => g.notes.set([{ rowId: node.id, colId: col.colId, text: null }], 'edit'),
    },
  ];
}
