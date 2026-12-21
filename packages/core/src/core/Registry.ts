import type {
  AggregateFn,
  CellParams,
  CellRendererResult,
  ColumnDef,
  EditorFactory,
  KeyCombo,
  RowData,
  ShortcutHandler,
} from '../types';
import type { Column } from '../model/ColumnModel';
import { aggregates as builtinAggregates } from '../model/aggregate';
import { builtinEditors } from '../editing/editors';

export type CellRendererFn<T = RowData> = (params: CellParams<T>) => CellRendererResult;
/** Runs after a body cell is drawn. Use it to add classes, attributes or extra elements. */
export type CellHook<T = RowData> = (cell: HTMLElement, params: CellParams<T>) => void;
/** Runs after a leaf header cell is drawn. */
export type HeaderHook<T = RowData> = (cell: HTMLElement, column: Column<T>) => void;

/**
 * Named building blocks a column can refer to by string, plus render hooks.
 * Plugins and apps add to it through `grid.register*` / `grid.addHook`.
 */
export class Registry<T = RowData> {
  readonly editors = new Map<string, EditorFactory<T>>(
    Object.entries(builtinEditors) as Array<[string, EditorFactory<T>]>,
  );
  readonly renderers = new Map<string, CellRendererFn<T>>();
  readonly aggregates: Record<string, AggregateFn<T>> = {
    // the built-in ones read only the values, so they fit rows of any type
    ...(builtinAggregates as Record<string, AggregateFn<T>>),
  };
  /** Column presets: `{ preset: 'money' }` merges these properties into the column. */
  readonly presets = new Map<string, Partial<ColumnDef<T>>>();
  readonly cellHooks: CellHook<T>[] = [];
  readonly headerHooks: HeaderHook<T>[] = [];
  /**
   * `grid.registerShortcut`: tried before the grid's own key actions, newest first.
   * `inEditors`: also inside cell editors and the find bar.
   */
  readonly shortcuts: Array<{ keys: KeyCombo[]; handler: ShortcutHandler; inEditors?: boolean }> =
    [];
}
