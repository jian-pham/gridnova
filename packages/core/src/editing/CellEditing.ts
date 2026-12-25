import type { CellEditor, RowNode } from '../types';
import type { Column } from '../model/ColumnModel';
import type { GridCore } from '../core/GridCore';
import { cloneRow, isSame } from '../utils/value';
import { editRichText, isRichText } from '../utils/richText';
import { editorFor } from './editors';
import { EditorRing } from './EditorRing';
import { runShortcut } from '../interaction/keys';

export interface EditSession<T> {
  node: RowNode<T>;
  col: Column<T>;
  rowIndex: number;
  colIndex: number;
  editor: CellEditor;
  closing: boolean;
}

/** Full-row editing: one editor per editable cell of a row, saved or cancelled together. */
export interface RowEditSession<T> {
  node: RowNode<T>;
  rowIndex: number;
  /** The row's editors, in display order. */
  cells: EditSession<T>[];
  /** The editor the user is in (or was in last). */
  active: EditSession<T>;
  closing: boolean;
}

/** Row action buttons of the `rowEditActions` column. */
export type RowEditAction = 'edit' | 'save' | 'cancel';

/**
 * Opens and closes the in-cell editors: one cell at a time, or every editable cell of a row
 * (`editType: 'row'`). Values are written through `EditService`.
 */
export class CellEditing<T> {
  private session: EditSession<T> | null = null;
  private row: RowEditSession<T> | null = null;

  /**
   * Editors whose cell someone else changed (`applyRemoteChanges`) while they still showed
   * the old value, with that value. Kept as they are, they are not written.
   */
  private readonly stale = new WeakMap<EditSession<T>, unknown>();

  /** The ring and shadow of the open cell editor, over the header and the pinned columns. */
  readonly ring: EditorRing<T>;

  constructor(private readonly g: GridCore<T>) {
    this.ring = new EditorRing(g);
  }

  /** The cell under this editor took a remote value; `shown` is the old one it displays. */
  markStale(s: EditSession<T>, shown: unknown, message: string): void {
    this.stale.set(s, shown);
    s.editor.el.classList.add('gn-editor-stale');
    s.editor.el.title = message;
  }

  private isStale(s: EditSession<T>, value: unknown): boolean {
    return this.stale.has(s) && isSame(this.stale.get(s), value);
  }

  /**
   * What an editor's value writes into its cell: text typed over a rich text value keeps the
   * runs of the text it left as it was, and new text takes the look of the character before it
   * (`editRichText`). A typed formula, or a value that is not text, replaces the runs.
   */
  private keepRuns(s: EditSession<T>, value: unknown): unknown {
    const old = s.col.getRaw(s.node.data);
    if (!isRichText(old) || typeof value !== 'string' || s.col.isFormulaText(value)) return value;
    return editRichText(old, value);
  }

  /** The open editor: the cell editor, or in full-row editing the one the user is in. */
  get current(): EditSession<T> | null {
    return this.session ?? this.row?.active ?? null;
  }

  /** The row being edited in full-row editing. */
  get rowSession(): RowEditSession<T> | null {
    return this.row;
  }

  /**
   * Opens the editor on a cell (the focused one by default), or with `editType: 'row'` the
   * editors of its whole row. Returns false when read-only.
   */
  start(rowIndex?: number, colIndex?: number, initialKey?: string): boolean {
    const { g } = this;
    const f = g.selection.focus;
    if (g.opts.editType === 'row') {
      const r = rowIndex ?? f?.rowIndex;
      return r !== undefined && this.startRow(r, colIndex ?? f?.colIndex ?? -1, initialKey);
    }
    if (g.opts.editType === 'form') return this.startForm(rowIndex, colIndex, initialKey);
    if ((this.session || this.row) && !this.stop()) return false;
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
        commit: () =>
          this.session === session && this.stop(false) && void g.edits.nextError(node, col.colId),
        cancel: () => this.session === session && this.stop(true),
      },
      g.registry.editors,
    );
    session.editor = editor;
    this.session = session;
    nameControls(editor.el, col.header);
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
    if (!editor.el.classList.contains('gn-editor-checkbox')) this.ring.show(editor.el);
    g.events.emit('editStart', { node, colId: col.colId });
    return true;
  }

  /**
   * `editType: 'form'`: the row form on the cell's row, the keyboard in the cell's field (with
   * the key typed, if any). Only where the cell itself could be edited, as for a cell editor.
   */
  private startForm(rowIndex?: number, colIndex?: number, initialKey?: string): boolean {
    const { g } = this;
    const f = g.selection.focus;
    const r = rowIndex ?? f?.rowIndex;
    const c = colIndex ?? f?.colIndex;
    if (r === undefined || c === undefined) return false;
    const node = g.display.rows[r];
    const col = g.columns.displayed[c];
    if (!node || !col || !g.isEditable(node, col, r)) return false;
    if ((this.session || this.row) && !this.stop()) return false;
    if (!f || f.rowIndex !== r || f.colIndex !== c) g.selection.set({ rowIndex: r, colIndex: c });
    const form = g.feature('rowForm');
    void form.open(node, { focus: col.colId }, initialKey);
    return form.isOpen;
  }

  private onKey(e: KeyboardEvent, session: EditSession<T>): void {
    e.stopPropagation();
    if (e.isComposing || runShortcut(this.g, e, true)) return;
    const { rowIndex, colIndex, node, col } = session;
    if (e.key === 'Escape') {
      e.preventDefault();
      this.stop(true);
    } else if (e.key === 'Enter' && !e.altKey) {
      e.preventDefault();
      if (!this.stop(false) || this.g.edits.nextError(node, col.colId)) return;
      // a row span is one cell: Enter goes on below (or above) the whole of it
      const span = this.g.body.rowSpanAt(rowIndex, colIndex);
      const next = e.shiftKey ? (span?.[0] ?? rowIndex) - 1 : (span?.[1] ?? rowIndex) + 1;
      if (next >= 0 && next < this.g.display.rows.length) {
        this.g.select.setFocus({ rowIndex: next, colIndex }, false);
        this.g.select.followFocus();
      }
    } else if (e.key === 'Tab') {
      e.preventDefault();
      if (this.stop(false) && !this.g.edits.nextError(node, col.colId))
        this.g.select.moveTab(e.shiftKey);
    }
  }

  /**
   * Closes the editor (in full-row editing: saves or cancels the row). Returns false when a
   * value is invalid (the editor stays open).
   */
  stop(cancel = false): boolean {
    if (this.row) return this.stopRow(cancel);
    const { g } = this;
    const s = this.session;
    if (!s || s.closing) return true;
    const { node, col, editor } = s;
    if (!cancel) {
      const typed = editor.getValue();
      // untouched while someone else changed the cell: writing it would undo their change
      if (this.isStale(s, typed)) return this.stop(true);
      const value = this.keepRuns(s, typed);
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
        g.frame.refused();
        editor.focus();
        return false;
      }
      this.close(s);
      g.edits.apply([{ node, col, value }], 'edit');
    } else {
      this.close(s);
      g.renderer.invalidateRows([node]);
    }
    g.grid.focus({ preventScroll: true });
    g.events.emit('editStop', { node, colId: col.colId, cancelled: cancel });
    return true;
  }

  private close(s: EditSession<T>): void {
    s.closing = true;
    this.session = null;
    this.ring.hide();
    s.editor.destroy?.();
    s.editor.el.parentElement?.classList.remove('gn-cell-editing');
    s.editor.el.remove();
  }

  /** Commits the open edit, or cancels it when a value is invalid. */
  commitQuietly(): void {
    if (this.row) {
      if (!this.saveRow(true)) this.stopRow(true);
    } else if (this.session && !this.stop(false)) this.stop(true);
  }

  // ------------------------------------------------------------ full-row editing

  /**
   * Opens editors in every editable cell of a row and puts the keyboard in the one of
   * `colIndex` (or the first one). On a row already being edited, moves to that cell.
   * Another row being edited is saved first; when it cannot be, nothing happens.
   */
  startRow(rowIndex: number, colIndex = -1, initialKey?: string): boolean {
    const { g } = this;
    const open = this.row;
    const node = g.display.rows[rowIndex];
    if (open && open.node === node) {
      const s = open.cells.find((c) => c.colIndex === colIndex);
      if (s) this.focusCell(s);
      return true;
    }
    if ((this.session || open) && !this.stop()) return false;
    if (!node) return false;
    const cells: EditSession<T>[] = [];
    g.columns.displayed.forEach((col, ci) => {
      if (!g.isEditable(node, col, rowIndex)) return;
      if (!g.events.ask('beforeEdit', g.cellParams(node, col, rowIndex))) return;
      cells.push({ node, col, rowIndex, colIndex: ci, closing: false } as EditSession<T>);
    });
    if (!cells.length) return false;
    const target = cells.find((s) => s.colIndex === colIndex) ?? cells[0];
    const row: RowEditSession<T> = { node, rowIndex, cells, active: target, closing: false };
    for (const s of row.cells) {
      s.editor = editorFor(
        {
          ...g.cellParams(node, s.col, rowIndex),
          value: s.col.getRaw(node.data),
          initialKey: s === target ? initialKey : undefined,
          // an editor that "commits" (a select that changed) leaves the row open
          commit: () => {},
          cancel: () => this.row === row && this.stopRow(true),
        },
        g.registry.editors,
      );
      const el = s.editor.el;
      nameControls(el, s.col.header);
      el.addEventListener('keydown', (e: KeyboardEvent) => this.onRowKey(e, row, s));
      el.addEventListener('focusin', () => {
        if (this.row !== row || row.closing || row.active === s) return;
        row.active = s;
        this.ringRow(s);
        g.selection.set({ rowIndex, colIndex: s.colIndex });
        g.select.afterChange(false);
      });
      el.addEventListener('mousedown', (e) => e.stopPropagation());
    }
    this.row = row;
    g.tooltip.hide();
    const f = g.selection.focus;
    if (!f || f.rowIndex !== rowIndex || f.colIndex !== target.colIndex)
      g.selection.set({ rowIndex, colIndex: target.colIndex });
    g.frame.ensureVisible(rowIndex, target.colIndex);
    // rebuilt cells of the row pick up their editors (see `decorate`)
    g.body.refreshNodes([node]);
    g.renderer.paint();
    target.editor.focus();
    this.ringRow(target);
    g.events.emit('rowEditStart', { node });
    return true;
  }

  /**
   * Called for each new body cell: a cell of the row being edited gets its editor back. Cells
   * come and go with scrolling; the editor elements, and what was typed in them, stay.
   */
  decorate(cell: HTMLElement, node: RowNode<T>, col: Column<T>): void {
    const row = this.row;
    if (!row || row.node !== node || row.closing) return;
    const s = row.cells.find((c) => c.col === col);
    if (!s) return;
    cell.classList.add('gn-cell-editing', 'gn-cell-row-editing');
    cell.appendChild(s.editor.el);
  }

  /** Moves the keyboard to one of the row's editors, scrolling it into view. */
  private focusCell(s: EditSession<T>): void {
    const row = this.row;
    if (!row) return;
    row.active = s;
    this.g.select.setFocus({ rowIndex: row.rowIndex, colIndex: s.colIndex }, false);
    s.editor.focus();
    this.ringRow(s);
  }

  /** In full-row editing the ring layer follows the focused editor (a check box has none). */
  private ringRow(s: EditSession<T>): void {
    if (s.editor.el.classList.contains('gn-editor-checkbox')) this.ring.hide();
    else this.ring.show(s.editor.el);
  }

  private onRowKey(e: KeyboardEvent, row: RowEditSession<T>, s: EditSession<T>): void {
    e.stopPropagation();
    if (e.isComposing || this.row !== row || runShortcut(this.g, e, true)) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      this.stopRow(true);
    } else if (e.key === 'Enter' && !e.altKey) {
      e.preventDefault();
      this.stopRow(false);
    } else if (e.key === 'Tab') {
      // round the row's editors, both ways
      e.preventDefault();
      const n = row.cells.length;
      const i = row.cells.indexOf(s);
      this.focusCell(row.cells[(i + (e.shiftKey ? n - 1 : 1)) % n]);
    }
  }

  /** The `rowEditActions` buttons. */
  rowAction(action: RowEditAction, rowIndex: number): void {
    if (action === 'edit') this.startRow(rowIndex);
    else if (this.row?.rowIndex === rowIndex) this.stopRow(action === 'cancel');
  }

  /**
   * In full-row editing, a click on a cell of the edited row that is not an editor (a
   * read-only cell, padding) puts the keyboard back in an editor instead of ending the edit.
   * Returns false when the click is not on the edited row.
   */
  keepRow(rowIndex: number, colIndex: number): boolean {
    const row = this.row;
    if (!row || row.rowIndex !== rowIndex) return false;
    this.focusCell(row.cells.find((c) => c.colIndex === colIndex) ?? row.active);
    return true;
  }

  /** Saves (checks the whole row first) or cancels the row. False: invalid, still open. */
  stopRow(cancel = false): boolean {
    const row = this.row;
    if (!row || row.closing) return true;
    if (!cancel) return this.saveRow(false);
    this.closeRow(row);
    this.g.renderer.invalidateRows([row.node]);
    this.afterRow(row, true);
    return true;
  }

  /**
   * Checks the row as it would be after the save: each edited cell (against the edited
   * row, so cross-column rules see the new values) and `rowValidator`. Messages on columns
   * in `highlight` mode do not stop the save: those cells are written and marked.
   * `quiet`: on failure leave the editors as they are (the caller cancels).
   */
  private saveRow(quiet: boolean): boolean {
    const { g } = this;
    const row = this.row;
    if (!row || row.closing) return true;
    const { node } = row;
    const draft = cloneRow(node.data);
    // editors left untouched while someone else changed their cell keep that change
    const typed = row.cells.map((s) => s.editor.getValue());
    const keep = row.cells.map((s, i) => !this.isStale(s, typed[i]));
    const values = row.cells.map((s, i) => this.keepRuns(s, typed[i]));
    row.cells.forEach((s, i) => keep[i] && s.col.setValue(draft, values[i]));
    const errors: Record<string, string> = {};
    row.cells.forEach((s, i) => {
      if (!keep[i]) return;
      const message = g.edits.validateValue(draft, s.col, values[i]);
      if (message) errors[s.col.colId] = message;
    });
    const extra = g.opts.rowValidator?.(draft);
    if (extra) for (const [k, v] of Object.entries(extra)) if (v) errors[k] ??= v;
    const blocks = (key: string) => {
      const col = g.dataColumn(key);
      return (col ? g.edits.modeOf(col) : g.opts.validationMode) !== 'highlight';
    };
    const blocking = Object.keys(errors).filter(blocks);
    if (blocking.length) {
      if (quiet) return false;
      this.refuse(row, values, errors, blocking);
      return false;
    }
    row.cells.forEach((s, i) => {
      const message = errors[s.col.colId];
      if (message && !isSame(s.col.getValue(node.data), values[i]))
        g.events.emit('validationError', {
          node,
          colId: s.col.colId,
          message,
          value: values[i],
          rejected: false,
        });
    });
    this.closeRow(row);
    const items = row.cells.flatMap((s, i) =>
      keep[i] ? [{ node, col: s.col, value: values[i] }] : [],
    );
    g.edits.apply(items, 'edit', true);
    this.afterRow(row, false);
    return true;
  }

  /** Marks the invalid editors, reports them and shows the first message. */
  private refuse(
    row: RowEditSession<T>,
    values: unknown[],
    errors: Record<string, string>,
    blocking: string[],
  ): void {
    const { g } = this;
    let first: EditSession<T> | undefined;
    row.cells.forEach((s, i) => {
      const id = s.col.colId;
      const message = blocking.includes(id) ? errors[id] : '';
      s.editor.el.classList.toggle('gn-editor-invalid', !!message);
      if (message) {
        s.editor.el.title = message;
        s.editor.el.setAttribute('aria-invalid', 'true');
        first ??= s;
        g.events.emit('validationError', {
          node: row.node,
          colId: id,
          message,
          value: values[i],
          rejected: true,
        });
      } else {
        s.editor.el.removeAttribute('title');
        s.editor.el.removeAttribute('aria-invalid');
      }
    });
    g.frame.refused();
    // a message for a column without an editor, or for the row (`_row`): show it where the user is
    const target = first ?? row.active;
    const text = first ? errors[first.col.colId] : errors[blocking[0]];
    this.focusCell(target);
    const anchor = target.editor.el.parentElement;
    if (anchor)
      g.tooltip.showMessageAt(anchor, text, () => this.row === row && row.active === target);
  }

  private closeRow(row: RowEditSession<T>): void {
    row.closing = true;
    this.row = null;
    this.g.tooltip.hide();
    this.ring.hide();
    for (const s of row.cells) {
      s.closing = true;
      s.editor.destroy?.();
      s.editor.el.parentElement?.classList.remove('gn-cell-editing', 'gn-cell-row-editing');
      s.editor.el.remove();
    }
  }

  private afterRow(row: RowEditSession<T>, cancelled: boolean): void {
    this.g.grid.focus({ preventScroll: true });
    this.g.events.emit('rowEditStop', { node: row.node, cancelled });
  }
}

/**
 * Names an editor's form controls after the column, unless the editor named them: the editor
 * sits in the cell, away from the header, so a screen reader would otherwise read "edit text".
 */
function nameControls(root: HTMLElement, name: string): void {
  const controls = root.matches('input, select, textarea')
    ? [root]
    : [...root.querySelectorAll<HTMLElement>('input, select, textarea')];
  for (const c of controls) {
    if (c.hasAttribute('aria-label') || c.hasAttribute('aria-labelledby')) continue;
    if ((c as HTMLInputElement).labels?.length) continue;
    if ((c as HTMLInputElement).type === 'hidden') continue;
    c.setAttribute('aria-label', name);
  }
}
