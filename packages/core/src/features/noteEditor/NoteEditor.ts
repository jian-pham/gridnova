import type { GridCore } from '../../core/GridCore';
import { el, placeFixed } from '../../ui/elements';
import type { FeatureService } from '../../core/modules';
import type { InputControl } from '../../types';

declare module '../../core/modules' {
  interface FeatureServices<T> {
    /** The cell note editor (`openNoteEditor`). */
    noteEditor: NoteEditor<T>;
  }
}

/**
 * The popup to write a cell's note: a text area beside the cell. Ctrl+Enter or a press outside
 * saves (as in Excel), Escape cancels. Blank text deletes the note.
 */
export class NoteEditor<T> implements FeatureService {
  private box: HTMLElement | null = null;
  private offs: Array<() => void> = [];
  private target: { rowId: string; colId: string } | null = null;
  private area: InputControl | null = null;

  constructor(private readonly g: GridCore<T>) {}

  get isOpen(): boolean {
    return !!this.box;
  }

  /** Opens for a cell, scrolled into view and focused. False when the cell is not shown. */
  open(rowId: string, colId: string): boolean {
    const { g } = this;
    this.close(false);
    const node = g.rows.get(rowId);
    const colIndex = g.columns.displayed.findIndex((c) => c.colId === colId && c.isData);
    if (!node || node.group || colIndex < 0 || g.pivot.active) return false;
    const rowIndex = g.view.reveal(node);
    if (rowIndex < 0) return false;
    g.editing.commitQuietly();
    g.select.setFocus({ rowIndex, colIndex }, false);
    g.frame.ensureVisible(rowIndex, colIndex);
    g.body.render();
    g.tooltip.hide();

    this.target = { rowId, colId };
    const box = (this.box = el('div', 'gn-note-editor', g.root));
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', g.text('noteEditorLabel'));
    const area = (this.area = g.inputControl({
      value: g.notes.get(rowId, colId) ?? '',
      kind: 'multiline',
      className: 'gn-note-input',
      label: g.text('noteEditorLabel'),
      onInput: () => {},
    }));
    if (area.el instanceof HTMLTextAreaElement) area.el.rows = 4;
    box.appendChild(area.el);
    const actions = el('div', 'gn-note-actions', box);
    const cancel = el('button', 'gn-btn', actions);
    cancel.type = 'button';
    cancel.textContent = g.text('noteCancel');
    cancel.addEventListener('click', () => this.close(false));
    const save = el('button', 'gn-btn gn-btn-primary', actions);
    save.type = 'button';
    save.textContent = g.text('noteSave');
    save.addEventListener('click', () => this.close(true));
    box.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        this.close(false);
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        this.close(true);
      }
    });

    this.place(box, g.body.visibleCell(rowIndex, colIndex));
    const outside = (e: Event) => {
      if (this.box && !this.box.contains(e.target as Node)) this.close(true);
    };
    const onScroll = () => this.close(true);
    document.addEventListener('mousedown', outside, true);
    // after a frame: the scroll that brought the cell into view is still to be reported
    const frame = requestAnimationFrame(() => {
      if (this.box === box)
        g.frame.scroller.addEventListener('scroll', onScroll, { passive: true });
    });
    this.offs.push(
      () => document.removeEventListener('mousedown', outside, true),
      () => cancelAnimationFrame(frame),
      () => g.frame.scroller.removeEventListener('scroll', onScroll),
    );
    // the popup sits beside the cell: focusing it must not scroll the grid
    if (area.el instanceof HTMLTextAreaElement) area.el.focus({ preventScroll: true });
    else area.focus();
    area.select?.();
    return true;
  }

  destroy(): void {
    this.close(false);
  }

  /** Closes, saving the text first when `save`. */
  close(save: boolean): void {
    const { box, target } = this;
    if (!box || !target) return;
    const text = this.area?.value ?? '';
    this.area?.destroy?.();
    this.area = null;
    this.box = null;
    this.target = null;
    this.offs.forEach((off) => off());
    this.offs = [];
    box.remove();
    if (save) this.g.notes.set([{ ...target, text }], 'edit');
    if (!this.g.destroyed) this.g.grid.focus({ preventScroll: true });
  }

  /** On the right of the cell (left when there is no room), inside the window. */
  private place(box: HTMLElement, cell: HTMLElement | undefined): void {
    const r = (cell ?? this.g.root).getBoundingClientRect();
    const b = box.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = document.documentElement.clientHeight || window.innerHeight;
    let left = r.right + 4;
    if (left + b.width > vw - 4) left = r.left - b.width - 4;
    const top = Math.min(r.top, vh - b.height - 4);
    placeFixed(box, Math.max(4, left), Math.max(4, top));
  }
}
