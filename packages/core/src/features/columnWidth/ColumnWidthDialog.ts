import type { GridCore } from '../../core/GridCore';
import { el, placeFixed } from '../../ui/elements';
import type { FeatureService } from '../../core/modules';

declare module '../../core/modules' {
  interface FeatureServices<T> {
    /** The header menu's "Column width…" dialog. */
    columnWidth: ColumnWidthDialog<T>;
  }
}

let seq = 0;

/**
 * The header menu's "Column width…": a small dialog under the header with the width in pixels,
 * the single-pointer way to resize a column (WCAG 2.5.7). Enter or OK sets it (kept within the
 * column's `minWidth` / `maxWidth`) and reads the new width out; Escape, Cancel or a press
 * outside leave it. Tab stays inside while it is open.
 */
export class ColumnWidthDialog<T> implements FeatureService {
  private box: HTMLElement | null = null;
  private colId: string | null = null;
  private offs: Array<() => void> = [];

  constructor(private readonly g: GridCore<T>) {}

  get isOpen(): boolean {
    return !!this.box;
  }

  /** Opens for a column, focused on the width. False for an unknown or fixed-width column. */
  open(colId: string): boolean {
    const { g } = this;
    this.close(false);
    const col = g.columns.get(colId);
    if (!col || !col.isData || col.def.resizable === false) return false;
    if (!g.protection.allows('allowFormatColumns')) return false;
    g.editing.commitQuietly();
    g.tooltip.hide();
    const id = `gn-width-${++seq}`;
    this.colId = colId;
    const box = (this.box = el('div', 'gn-width-dialog', g.root));
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', g.text('columnWidthTitle', { column: col.header }));
    const label = el('label', 'gn-width-label', box);
    label.textContent = g.text('columnWidthInput');
    label.htmlFor = `${id}-input`;
    const input = el('input', 'gn-width-input', box);
    input.id = `${id}-input`;
    input.type = 'number';
    input.step = '1';
    input.min = String(col.minWidth);
    if (Number.isFinite(col.maxWidth)) input.max = String(col.maxWidth);
    input.value = String(Math.round(col.width));
    const hint = el('div', 'gn-width-hint', box);
    hint.id = `${id}-hint`;
    hint.textContent = Number.isFinite(col.maxWidth)
      ? g.text('columnWidthRange', {
          min: g.announcer.number(col.minWidth),
          max: g.announcer.number(col.maxWidth),
        })
      : g.text('columnWidthMin', { min: g.announcer.number(col.minWidth) });
    input.setAttribute('aria-describedby', hint.id);
    const actions = el('div', 'gn-note-actions', box);
    const cancel = el('button', 'gn-btn', actions);
    cancel.type = 'button';
    cancel.textContent = g.text('columnWidthCancel');
    cancel.addEventListener('click', () => this.close(false));
    const ok = el('button', 'gn-btn gn-btn-primary', actions);
    ok.type = 'button';
    ok.textContent = g.text('columnWidthApply');
    ok.addEventListener('click', () => this.close(true));
    input.addEventListener('input', () => input.removeAttribute('aria-invalid'));
    box.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        this.close(false);
      } else if (e.key === 'Enter' && e.target === input) {
        e.preventDefault();
        this.close(true);
      } else if (e.key === 'Tab') {
        // keep the focus in the dialog: from the last control to the first and back
        const stops = [input, cancel, ok];
        const at = stops.indexOf(document.activeElement as HTMLInputElement);
        const next = e.shiftKey ? (at <= 0 ? stops.length - 1 : at - 1) : (at + 1) % stops.length;
        e.preventDefault();
        stops[next].focus();
      }
    });

    this.place(box, colId);
    const outside = (e: Event) => {
      if (this.box && !this.box.contains(e.target as Node)) this.close(false);
    };
    document.addEventListener('mousedown', outside, true);
    this.offs.push(() => document.removeEventListener('mousedown', outside, true));
    input.focus({ preventScroll: true });
    input.select();
    return true;
  }

  destroy(): void {
    this.close(false);
  }

  /**
   * Closes, setting the width first when `apply`. A width that is not a number keeps the dialog
   * open with the field marked invalid; one past the column's limits is brought within them.
   */
  close(apply: boolean): void {
    const { box, colId, g } = this;
    if (!box || !colId) return;
    if (apply) {
      const input = box.querySelector('input')!;
      const width = Number(input.value.trim().replace(',', '.'));
      if (!input.value.trim() || !Number.isFinite(width)) {
        input.setAttribute('aria-invalid', 'true');
        input.focus();
        return;
      }
      this.dismiss();
      const col = g.columns.get(colId);
      if (col) {
        g.cols.setWidth(colId, Math.round(width));
        g.announcer.announce(g.announcer.widthText(colId, col.width));
      }
    } else this.dismiss();
    if (!g.destroyed) g.grid.focus({ preventScroll: true });
  }

  private dismiss(): void {
    this.box?.remove();
    this.box = null;
    this.colId = null;
    this.offs.forEach((off) => off());
    this.offs = [];
  }

  /** Under the column's header cell (inside the window), else at the grid's top corner. */
  private place(box: HTMLElement, colId: string): void {
    const { g } = this;
    const cell = [...g.frame.header.el.querySelectorAll<HTMLElement>('.gn-header-leaf')].find(
      (c) => c.dataset.colId === colId,
    );
    const r = (cell ?? g.root).getBoundingClientRect();
    const b = box.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = document.documentElement.clientHeight || window.innerHeight;
    const left = Math.min(g.rtl ? r.right - b.width : r.left, vw - b.width - 4);
    const top = Math.min(r.bottom + 2, vh - b.height - 4);
    placeFixed(box, Math.max(4, left), Math.max(4, top));
  }
}
