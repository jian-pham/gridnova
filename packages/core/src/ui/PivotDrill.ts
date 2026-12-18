/* eslint-disable @typescript-eslint/no-explicit-any */
import type { ColumnDef, GridOptions, PivotDrillDownParams } from '../types';
import type { Grid } from '../api/Grid';
import type { GridCore } from '../core/GridCore';
import { el } from './elements';

let seq = 0;

/** Read-only copies of column definitions, header groups kept. */
function readOnly<T>(defs: ColumnDef<T>[]): ColumnDef<T>[] {
  return defs.map((d) =>
    d.children ? { ...d, children: readOnly(d.children) } : { ...d, editable: false },
  );
}

/**
 * The built-in drill-down of a pivot cell (`pivotDrillDown: true`): a modal dialog with a
 * read-only grid of the source rows behind the cell's number, with the grid's own columns.
 */
export class PivotDrill<T> {
  private dialog: HTMLDialogElement | null = null;
  private inner: Grid<T> | null = null;
  private returnFocus: HTMLElement | null = null;

  constructor(private readonly g: GridCore<T>) {}

  get isOpen(): boolean {
    return !!this.dialog;
  }

  /** The grid inside the open dialog, if any. */
  get grid(): Grid<T> | null {
    return this.inner;
  }

  /** What the cell is: its row values, column values and value name, or "All rows". */
  describe(params: PivotDrillDownParams<T>): string {
    const { g } = this;
    const parts: string[] = [];
    const meta = g.pivot.meta;
    params.rowKeys.forEach((key, i) => {
      const col = meta ? g.columns.get(meta.rowFields[i]) : undefined;
      parts.push(
        key == null || key === ''
          ? g.text('blank')
          : col
            ? col.format(key, { value: key } as any, g.opts.locale)
            : String(key),
      );
    });
    if (!parts.length) parts.push(g.text('pivotDrillAll'));
    const col = g.columns.get(params.colId);
    if (col) for (const h of [...col.groups.map((x) => x.header ?? ''), col.header]) parts.push(h);
    return parts.filter(Boolean).join(' · ');
  }

  open(params: PivotDrillDownParams<T>): void {
    const { g } = this;
    this.close();
    g.editing.commitQuietly();
    g.menu.close();
    this.returnFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const dialog = el('dialog', 'gn-dialog gn-pivot-drill', g.root) as HTMLDialogElement;
    this.dialog = dialog;
    const titleId = `gn-pd-title-${++seq}`;
    dialog.setAttribute('aria-labelledby', titleId);
    const head = el('div', 'gn-pivot-drill-head', dialog);
    const title = el('h2', 'gn-form-title', head);
    title.id = titleId;
    const cell = this.describe(params);
    // with a data source the count comes with its first answer
    const setTitle = (count: number | string) =>
      (title.textContent = g.text('pivotDrillTitle', { cell, count }));
    setTitle(params.dataSource ? '…' : params.rows.length);
    const close = el('button', 'gn-btn gn-pivot-drill-close', head) as HTMLButtonElement;
    close.type = 'button';
    close.textContent = '×';
    close.setAttribute('aria-label', g.text('pivotDrillClose'));
    close.addEventListener('click', () => this.close());
    const host = el('div', 'gn-pivot-drill-grid', dialog);

    const o = g.opts;
    const options: GridOptions<T> = {
      columns: readOnly(g.pivot.sourceDefs()),
      ...(params.dataSource
        ? { dataSource: params.dataSource, getRowId: o.getRowId }
        : { rowData: params.rows }),
      defaultColumn: { ...o.defaultColumn, editable: false },
      localeText: o.localeText,
      locale: o.locale,
      rtl: o.rtl,
      theme: o.theme,
      density: o.density,
      nativeControls: o.nativeControls,
      components: o.components,
      icons: o.icons,
      rowHeight: o.rowHeight,
    } as GridOptions<T>;
    // the grid class itself, not an import: the core does not import its facade
    const GridClass = g.api.constructor as new (el: HTMLElement, o: GridOptions<T>) => Grid<T>;
    this.inner = new GridClass(host, options);
    if (params.dataSource)
      this.inner.on('rowsLoaded', (e) => {
        if (!e.groupKeys.length && e.rowCount !== null) setTitle(e.rowCount);
      });

    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      this.close();
    });
    dialog.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.close();
      }
      // keys typed here are not the outer grid's shortcuts
      e.stopPropagation();
    });
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    close.focus();
  }

  close(): void {
    const dialog = this.dialog;
    if (!dialog) return;
    this.dialog = null;
    this.inner?.destroy();
    this.inner = null;
    if (dialog.open && typeof dialog.close === 'function') dialog.close();
    dialog.remove();
    const back = this.returnFocus;
    this.returnFocus = null;
    if (this.g.destroyed) return;
    if (back?.isConnected) back.focus({ preventScroll: true });
    else this.g.grid.focus({ preventScroll: true });
  }
}
