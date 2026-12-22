// What the timeline reads from rows and writes back through their columns.
import type { GridCore } from '../../core/GridCore';
import type { Column } from '../../model/ColumnModel';
import type { RowNode, TimelineOptions } from '../../types';
import { getPath, isBlank } from '../../utils/value';

/** The ids of the tasks a row waits for: an array, or text with commas, semicolons or spaces. */
export function predecessorIds(value: unknown): string[] {
  if (isBlank(value)) return [];
  const list = Array.isArray(value) ? value : String(value).split(/[,;\s]+/);
  return list.filter((v) => !isBlank(v)).map((v) => String(v).trim());
}

/** The text of a bar: a property of the row, or a function of it. */
export function labelOf<T>(o: TimelineOptions<T>, row: T): string {
  if (typeof o.label === 'function') return o.label(row) ?? '';
  if (!o.label) return '';
  const v = getPath(row, o.label);
  return isBlank(v) ? '' : String(v);
}

/** A task's name for people: its label, else its id. */
export function nameOf<T>(o: TimelineOptions<T>, node: RowNode<T>): string {
  return labelOf(o, node.data) || node.id;
}

/** The column that a field is written through, as `updateRow` finds it. */
export function columnOf<T>(g: GridCore<T>, field: string): Column<T> | undefined {
  return g.dataColumn(field) ?? g.columns.all.find((c) => c.field === field);
}

/** Whether a row's field may be written: a column of it, editable for that row. */
export function writable<T>(g: GridCore<T>, node: RowNode<T>, field: string): boolean {
  const col = columnOf(g, field);
  return !!col && g.isEditable(node, col, -1);
}
