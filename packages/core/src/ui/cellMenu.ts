import type { Column } from '../model/ColumnModel';
import type { GridCore } from '../core/GridCore';
import type { CellFormat, CellFormatPatch, MenuItem, RowNode } from '../types';

/**
 * The grid's own right-click menu of a cell, for the features that need one (`notes`,
 * `userFormatting`).
 * Empty when none is on, so the browser's menu shows as before.
 */
export function cellMenuItems<T>(g: GridCore<T>, node: RowNode<T>, col: Column<T>): MenuItem[] {
  if (!col.isData || node.group || node.pinned || node.loading || g.pivot.active) return [];
  const items: MenuItem[] = [];
  if (g.opts.notes) items.push(...noteItems(g, node, col));
  if (g.opts.userFormatting) {
    if (items.length) items.push('separator');
    items.push(...formatItems(g, node, col));
  }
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
  const items = cellMenuItems(g, node, col);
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
