import type { Column } from '../model/ColumnModel';
import type { RowData } from './common';
import type { ColumnDef } from './column';
import type { IconSpec } from './options';

/** One entry of a grid menu, or `'separator'` for a divider line. */
export type MenuItem = MenuEntry | 'separator';

export interface MenuEntry {
  /** Stable id, so a `headerMenu` function can find, move or drop built-in items. */
  id?: string;
  label: string;
  /** Any icon: SVG / HTML string, element, or a function returning a node. */
  icon?: IconSpec;
  /** Text shown on the right, e.g. a shortcut. */
  hint?: string;
  /** Shows a check mark. */
  checked?: boolean;
  disabled?: boolean;
  /** Extra class on the item. */
  className?: string;
  /** Runs when the item is chosen. The menu closes first. */
  action?: () => void;
  /** A submenu. */
  items?: MenuItem[];
}

export interface HeaderGroupMenuParams<T = RowData> {
  /** The group's definition (the column with `children`). */
  group: ColumnDef<T>;
  /** Data columns under the group, hidden ones included. */
  columns: Column<T>[];
  /** The built-in items for this group. Return them changed, filtered or extended. */
  items: MenuItem[];
}

export interface HeaderMenuParams<T = RowData> {
  column: Column<T>;
  /** The built-in items for this column. Return them changed, filtered or extended. */
  items: MenuItem[];
}
