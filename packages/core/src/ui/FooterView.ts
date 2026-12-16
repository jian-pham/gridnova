/* eslint-disable @typescript-eslint/no-explicit-any */
import type { GridCore } from '../core/GridCore';
import { PANES } from './Frame';
import { clear, el } from './elements';

/** Totals row: aggregates under their columns, the label under the first other column. */
export class FooterView<T> {
  constructor(private readonly g: GridCore<T>) {}

  render(): void {
    const { g } = this;
    if (!g.showFooter) return;
    const treeCol = g.treeColumn;
    const labelCol =
      treeCol && !treeCol.def.aggregate
        ? treeCol
        : g.columns.displayed.find((c) => c.isData && !c.def.aggregate);
    for (const p of PANES) {
      const pane = g.frame.footer[p];
      clear(pane);
      pane.style.height = `${g.frame.footerHeight}px`;
      for (const col of g.columns.panes[p]) {
        const cell = el('div', 'gn-cell gn-footer-cell', pane);
        cell.setAttribute('role', 'gridcell');
        cell.setAttribute('aria-colindex', String(g.columns.displayed.indexOf(col) + 1));
        cell.style.left = `${col.left}px`;
        cell.style.width = `${col.width}px`;
        if (col.def.aggregate) {
          const v = g.display.totals[col.colId];
          cell.textContent = col.format(
            v,
            { value: v, column: col, api: g.api } as any,
            g.opts.locale,
          );
          cell.classList.add(`gn-align-${col.def.align ?? 'right'}`);
        } else if (col === labelCol) {
          cell.textContent = g.text('total');
          cell.classList.add('gn-footer-label');
        }
      }
    }
  }
}
