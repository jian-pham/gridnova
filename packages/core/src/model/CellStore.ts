/**
 * Values attached to cells (notes, formats), keyed by row id then column id. Keyed by id,
 * not by position, so they follow a row through sort, filter, grouping and paging.
 */
export class CellStore<V> {
  private readonly rows = new Map<string, Map<string, V>>();

  get(rowId: string, colId: string): V | undefined {
    return this.rows.get(rowId)?.get(colId);
  }

  /** Sets a value, or deletes it with undefined. */
  set(rowId: string, colId: string, value: V | undefined): void {
    let cols = this.rows.get(rowId);
    if (value === undefined) {
      if (!cols) return;
      cols.delete(colId);
      if (!cols.size) this.rows.delete(rowId);
      return;
    }
    if (!cols) this.rows.set(rowId, (cols = new Map()));
    cols.set(colId, value);
  }

  /** True when the row has any value: a quick test before looking at its cells. */
  hasRow(rowId: string): boolean {
    return this.rows.has(rowId);
  }

  entries(): Array<{ rowId: string; colId: string; value: V }> {
    const out: Array<{ rowId: string; colId: string; value: V }> = [];
    for (const [rowId, cols] of this.rows)
      for (const [colId, value] of cols) out.push({ rowId, colId, value });
    return out;
  }

  /** Drops the rows `keep` says no to. */
  prune(keep: (rowId: string) => boolean): void {
    for (const rowId of [...this.rows.keys()]) if (!keep(rowId)) this.rows.delete(rowId);
  }

  clear(): void {
    this.rows.clear();
  }

  get size(): number {
    return this.rows.size;
  }
}
