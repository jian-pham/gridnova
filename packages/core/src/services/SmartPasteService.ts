import type { GridCore } from '../core/GridCore';
import type { Column } from '../model/ColumnModel';
import type { CellUpdate } from './EditService';
import type { RowData, SmartPasteOptions, SmartPasteResult } from '../types';
import { setPath } from '../utils/value';
import { describeColumn } from './QueryService';

/**
 * Smart paste (`smartPaste` option): free text goes to the app's hook, which returns rows of
 * values by column; the grid parses and checks them as it does a paste, and adds them as new
 * rows or writes them from the focused row down.
 */
export class SmartPasteService<T> {
  private controller: AbortController | null = null;
  /** When Ctrl+Shift+V was pressed: the paste event that follows is a smart paste. */
  private armedAt = -Infinity;

  constructor(private readonly g: GridCore<T>) {}

  get enabled(): boolean {
    return !!this.g.opts.smartPaste;
  }

  /** Ctrl+Shift+V: the browser's paste event comes next, with the clipboard text. */
  arm(): void {
    this.armedAt = performance.now();
  }

  /** True once after `arm()`, for the paste event it started. */
  takeArmed(): boolean {
    const on = performance.now() - this.armedAt < 1000;
    this.armedAt = -Infinity;
    return on;
  }

  /** Columns the hook may fill: data columns with a field, not computed. */
  private columns(): Column<T>[] {
    return this.g.query.dataColumns().filter((c) => c.field && !c.computed && !c.def.ai);
  }

  private column(key: string): Column<T> | undefined {
    const cols = this.columns();
    return cols.find((c) => c.colId === key) ?? cols.find((c) => c.field === key);
  }

  /** A value as the column stores it: text is parsed as a typed or pasted value is. */
  private value(col: Column<T>, v: unknown, row: T): unknown {
    return typeof v === 'string' ? col.parse(v, row) : v;
  }

  async run(o: SmartPasteOptions = {}): Promise<SmartPasteResult> {
    const { g } = this;
    const result: SmartPasteResult = { rows: [], rowIds: [], skipped: [], errors: [] };
    const handler = g.opts.smartPaste;
    if (!handler) return { ...result, errors: [g.text('smartPasteOff')] };
    const text = o.text ?? (await g.clipboard.read()) ?? '';
    if (!text.trim()) return { ...result, errors: [g.text('smartPasteEmpty')] };
    const into = o.into ?? 'new';
    this.controller?.abort();
    const controller = (this.controller = new AbortController());
    const pad = (n: number) => String(n).padStart(2, '0');
    const d = new Date();
    g.frame.setStatus(g.text('smartPasteWorking'));
    let rows: Array<Record<string, unknown>>;
    try {
      rows = await handler(text, {
        columns: this.columns().map(describeColumn),
        into,
        locale: g.opts.locale,
        today: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
        signal: controller.signal,
      });
    } catch (err) {
      if (this.controller === controller) g.frame.setStatus(null);
      return { ...result, errors: [err instanceof Error ? err.message : String(err)] };
    }
    if (controller.signal.aborted || g.destroyed)
      return { ...result, errors: [g.text('askCancelled')] };
    this.controller = null;
    g.frame.setStatus(null);
    if (!Array.isArray(rows) || rows.some((r) => !r || typeof r !== 'object'))
      return { ...result, errors: [g.text('smartPasteBadAnswer')] };
    result.rows = rows;

    if (into === 'new') {
      const fresh = rows.map((r, i) => {
        const row = {} as T;
        for (const [key, v] of Object.entries(r)) {
          const col = this.column(key);
          if (!col) {
            result.skipped.push(`${i + 1}.${key}`);
            continue;
          }
          const value = this.value(col, v, row);
          if (value === undefined && v !== undefined) result.skipped.push(`${i + 1}.${key}`);
          else setPath(row as RowData, col.field!, value);
        }
        return row;
      });
      const nodes = g.data.addRows(fresh, {});
      result.rowIds = nodes.map((n) => n.id);
    } else {
      const start = g.selection.focus?.rowIndex ?? 0;
      const items: CellUpdate<T>[] = [];
      rows.forEach((r, i) => {
        const rowIndex = start + i;
        const node = g.display.rows[rowIndex];
        if (!node || node.group) {
          result.skipped.push(`${i + 1}`);
          return;
        }
        for (const [key, v] of Object.entries(r)) {
          const col = this.column(key);
          if (!col || !g.isEditable(node, col, rowIndex)) {
            result.skipped.push(`${i + 1}.${key}`);
            continue;
          }
          items.push({ node, col, value: this.value(col, v, node.data) });
        }
        result.rowIds.push(node.id);
      });
      g.edits.apply(items, 'paste');
    }
    g.events.emit('smartPasted', { ...result });
    return result;
  }

  dispose(): void {
    this.controller?.abort();
    this.controller = null;
  }
}
