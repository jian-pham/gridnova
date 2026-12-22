import type { Column } from '../model/ColumnModel';
import type { RowData } from './common';
import type { CellParams, ColumnDef } from './column';
import type { IconSpec } from './options';

/** One entry of a grid menu, or `'separator'` for a divider line. */
export type MenuItem = MenuEntry | 'separator';

export interface MenuEntry {
  /** Stable id, so a `headerMenu` function can find, move or drop built-in items. */
  id?: string;
  /** The text shown. */
  label: string;
  /** Any icon: SVG / HTML string, element, or a function returning a node. */
  icon?: IconSpec;
  /** Text shown on the right, e.g. a shortcut. */
  hint?: string;
  /**
   * Shows a check mark. `'mixed'` shows a dash instead, for an item that stands for several
   * things of which only some are on (a header group in the column list).
   */
  checked?: boolean | 'mixed';
  /** How far in the item sits, for a tree of items such as the column list: 0, 1, 2… */
  level?: number;
  /**
   * Makes the item a branch of a tree, with a button that opens and closes it: closed, the
   * items after it at a greater `level` are not shown. The menu sets it when the user opens
   * or closes the branch (the button, or Right and Left).
   */
  expanded?: boolean;
  /** Shows the item greyed out; it cannot be chosen. */
  disabled?: boolean;
  /** Extra class on the item. */
  className?: string;
  /** Runs when the item is chosen. The menu closes first, unless `keepOpen`. */
  action?: () => void;
  /**
   * Choosing the item leaves the menu open, for items chosen one after another (the column
   * list). The menu draws its items again after the action: change their `checked`,
   * `disabled` or `label` in it to show the new state.
   */
  keepOpen?: boolean;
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
  /** The column whose header menu opens. */
  column: Column<T>;
  /** The built-in items for this column. Return them changed, filtered or extended. */
  items: MenuItem[];
}

/** What a `cellMenu` function gets: the cell, the event, and the grid's own items. */
export type CellMenuParams<T = RowData> = CellParams<T> & {
  /** The right click (or long press) that opens the menu. */
  event: MouseEvent;
  /**
   * The built-in items for this cell (notes, cell formats). Empty when neither `notes` nor
   * `userFormatting` is on, and on group, pinned and special cells. Return them changed,
   * filtered or extended.
   */
  items: MenuItem[];
};
