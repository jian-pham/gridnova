import type { CellEditor, RowNode } from '../types';
import type { Column } from '../model/ColumnModel';
import type { GridCore } from '../core/GridCore';
import { editorFor } from './editors';

export interface EditSession<T> {
  node: RowNode<T>;
  col: Column<T>;
  rowIndex: number;
  colIndex: number;
  editor: CellEditor;
  closing: boolean;
}

/** Opens and closes the in-cell editor. Values are written through `EditService`. */
export class CellEditing<T> {
  private session: EditSession<T> | null = null;

  constructor(private readonly g: GridCore<T>) {}

  get current(): EditSession<T> | null {
    return this.session;
  }

  /** Opens the editor on a cell (the focused one by default). Returns false when read-only. */
  start(rowIndex?: number, colIndex?: number, initialKey?: string): boolean {
    const { g } = this;
    if (this.session && !this.stop()) return false;
    const f = g.selection.focus;
    const r = rowIndex ?? f?.rowIndex;
    const c = colIndex ?? f?.colIndex;
    if (r === undefined || c === undefined) return false;
    const node = g.display.rows[r];
    const col = g.columns.displayed[c];
    if (!node || !col || !g.isEditable(node, col, r)) return false;
    if (!g.events.ask('beforeEdit', g.cellParams(node, col, r))) return false;
    if (!f || f.rowIndex !== r || f.colIndex !== c) g.selection.set({ rowIndex: r, colIndex: c });
    g.frame.ensureVisible(r, c);
    g.body.render();
    g.renderer.paint();
    const cell = g.body.visibleCell(r, c);
    if (!cell) return false;

    const session = { node, col, rowIndex: r, colIndex: c, closing: false } as EditSession<T>;
    const editor = editorFor(
      {
        ...g.cellParams(node, col, r),
        // a typed formula is edited as its text, not its result
        value: col.getRaw(node.data),
        initialKey,
        commit: () => this.session === session && this.stop(false),
        cancel: () => this.session === session && this.stop(true),
      },
      g.registry.editors,
    );
    session.editor = editor;
    this.session = session;
    cell.classList.add('gn-cell-editing');
    cell.appendChild(editor.el);
    editor.el.addEventListener('keydown', (e: KeyboardEvent) => this.onKey(e, session));
    editor.el.addEventListener('focusout', () => {
      // let clicks inside the editor (date pickers, selects) settle first
      setTimeout(() => {
        if (this.session !== session || session.closing) return;
        if (editor.el.contains(document.activeElement)) return;
        this.commitQuietly();
      }, 0);
    });
    editor.el.addEventListener('mousedown', (e) => e.stopPropagation());
    editor.focus();
    g.events.emit('editStart', { node, colId: col.colId });
    return true;
  }

  private onKey(e: KeyboardEvent, session: EditSession<T>): void {
    e.stopPropagation();
    if (e.isComposing) return;
    const { rowIndex, colIndex } = session;
    if (e.key === 'Escape') {
      e.preventDefault();
      this.stop(true);
    } else if (e.key === 'Enter' && !e.altKey) {
      e.preventDefault();
      if (!this.stop(false)) return;
      const next = rowIndex + (e.shiftKey ? -1 : 1);
      if (next >= 0 && next < this.g.display.rows.length) {
        this.g.select.setFocus({ rowIndex: next, colIndex }, false);
      }
    } else if (e.key === 'Tab') {
      e.preventDefault();
      if (this.stop(false)) this.g.select.moveTab(e.shiftKey);
    }
  }

  /** Closes the editor. Returns false when the value is invalid (the editor stays open). */
  stop(cancel = false): boolean {
    const { g } = this;
    const s = this.session;
    if (!s || s.closing) return true;
    const { node, col, editor } = s;
    if (!cancel) {
      const value = editor.getValue();
      // in highlight mode the value goes in and `apply` marks the cell and reports it
      const message =
        g.edits.modeOf(col) !== 'highlight' && g.edits.validateValue(node.data, col, value);
      if (message) {
        editor.el.classList.add('gn-editor-invalid');
        editor.el.title = message;
        g.events.emit('validationError', {
          node,
          colId: col.colId,
          message,
          value,
          rejected: true,
        });
        editor.focus();
        return false;
      }
      this.close(s);
      g.edits.apply([{ node, col, value }], 'edit');
    } else {
      this.close(s);
      g.renderer.invalidateRows([node]);
    }
    g.root.focus({ preventScroll: true });
    g.events.emit('editStop', { node, colId: col.colId, cancelled: cancel });
    return true;
  }

  private close(s: EditSession<T>): void {
    s.closing = true;
    this.session = null;
    s.editor.destroy?.();
    s.editor.el.parentElement?.classList.remove('gn-cell-editing');
    s.editor.el.remove();
  }

  /** Commits the open edit, or cancels it when the value is invalid. */
  commitQuietly(): void {
    if (this.session && !this.stop(false)) this.stop(true);
  }
}
