import type { KeyAction } from '../types';
import type { GridCore } from '../core/GridCore';
import type { Column } from '../model/ColumnModel';
import type { RowNode } from '../types';
import { openCellMenu } from '../ui/cellMenu';
import { actionFor, runShortcut } from './keys';
import { openCellLink } from '../export/links';

/** The keys the browser turns into copy / cut / paste events. */
const NATIVE_CLIPBOARD: Record<string, 'copy' | 'cut' | 'paste'> = {
  c: 'copy',
  x: 'cut',
  v: 'paste',
};

/**
 * Excel-like keyboard: move, extend, edit, clear, undo, select all. The command keys are
 * actions that `keyBindings` can move; `registerShortcut` keys come first.
 */
export class KeyboardHandler<T> {
  constructor(private readonly g: GridCore<T>) {}

  attach(): void {
    this.g.listeners.on<KeyboardEvent>(this.g.root, 'keydown', (e) => this.onKeyDown(e));
  }

  private onKeyDown(e: KeyboardEvent): void {
    const { g } = this;
    if (g.editing.current || e.target !== g.grid) return;
    const rows = g.display.rows.length;
    const cols = g.columns.displayed.length;
    if (!rows || !cols) {
      this.runShortcut(e);
      return;
    }
    const ctrl = e.ctrlKey || e.metaKey;
    // right to left: the next column is on the left
    const key =
      this.g.rtl && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
        ? e.key === 'ArrowLeft'
          ? 'ArrowRight'
          : 'ArrowLeft'
        : e.key;
    if (g.headerKeys.active && g.headerKeys.onKey(e, key)) return;
    const f = g.selection.focus ?? { rowIndex: 0, colIndex: g.firstDataCol() };
    const node = g.display.rows[f.rowIndex];
    const col = g.columns.displayed[f.colIndex];
    // rows that fit in the viewport below the focused row (rows may differ in height)
    const from = g.heights.top(f.rowIndex);
    const pageRows = Math.max(
      1,
      g.heights.indexAt(from + g.frame.bodyViewportHeight) - f.rowIndex - 1,
    );
    if (node && col) {
      g.events.emit('cellKeyDown', { ...g.cellParams(node, col, f.rowIndex), event: e });
      if (e.defaultPrevented) return;
    }
    if (this.runShortcut(e)) return;
    const editable = g.isEditable(node, col, f.rowIndex);
    const canToggle = g.hierarchical && col === g.treeColumn && g.canOpen(node);
    // the master–detail toggle opens with → and closes with ←, like a tree row
    const detail = !canToggle && col === g.details.toggleColumn && g.details.isMaster(node);

    const go = (rowIndex: number, colIndex: number, extend = false, sideways?: 1 | -1) => {
      e.preventDefault();
      g.select.setFocus(
        {
          rowIndex: Math.max(0, Math.min(rows - 1, rowIndex)),
          colIndex: Math.max(0, Math.min(cols - 1, colIndex)),
        },
        extend && g.opts.enableRangeSelection,
        ctrl ? undefined : sideways,
      );
      g.select.followFocus();
    };
    // one step up or down passes over a whole merged cell, as in Excel
    const step = (dir: 1 | -1) => {
      const span = g.body.mergeSpan(f.rowIndex, f.colIndex);
      return span ? (dir > 0 ? span[1] + 1 : span[0] - 1) : f.rowIndex + dir;
    };
    const toggleBool = () =>
      g.edits.apply([{ node, col, value: !col.getValue(node.data) }], 'edit');

    if (this.cellMetaKey(e, key, ctrl, node, col)) return;
    if (this.menuKey(e, key, ctrl, f.rowIndex, f.colIndex)) return;

    const action = actionFor(e, g.opts.keyBindings);
    // an action that does not apply here (row moves without a rowDrag column) leaves the key
    if (action && this.run(action, e) !== false) return;
    if (ctrl && !e.altKey && !e.shiftKey && NATIVE_CLIPBOARD[key.toLowerCase()]) {
      // copy / cut / paste moved to other keys: these must not copy, cut or paste either
      e.preventDefault();
      return;
    }

    switch (key) {
      case 'ArrowUp':
        // Alt+↑: the group row (or tree parent) of the row, even when only its sticky copy shows
        if (e.altKey && !ctrl && !e.shiftKey) {
          e.preventDefault();
          const at = this.parentRow(f.rowIndex);
          // on the column with the chevron, so ← closes the group from there
          const tree = g.treeColumn ? g.columns.displayed.indexOf(g.treeColumn) : -1;
          if (at >= 0) go(at, tree >= 0 ? tree : f.colIndex);
          return;
        }
        // ↑ on the first row: into the header
        if (!ctrl && !e.shiftKey && f.rowIndex === 0 && !g.frame.header.el.hidden) {
          e.preventDefault();
          return g.headerKeys.enter(f.colIndex);
        }
        return go(ctrl ? 0 : step(-1), f.colIndex, e.shiftKey);
      case 'ArrowDown':
        return go(ctrl ? rows - 1 : step(1), f.colIndex, e.shiftKey);
      case 'ArrowLeft':
        if (!e.shiftKey && !ctrl && canToggle && node.expanded) {
          e.preventDefault();
          return g.view.toggleNode(node, false);
        }
        if (!e.shiftKey && !ctrl && detail && g.details.isOpen(node)) {
          e.preventDefault();
          g.details.set(node, false);
          return;
        }
        return go(f.rowIndex, ctrl ? g.firstDataCol() : f.colIndex - 1, e.shiftKey, -1);
      case 'ArrowRight':
        if (!e.shiftKey && !ctrl && canToggle && !node.expanded) {
          e.preventDefault();
          return g.view.toggleNode(node, true);
        }
        if (!e.shiftKey && !ctrl && detail && !g.details.isOpen(node)) {
          e.preventDefault();
          g.details.set(node, true);
          return;
        }
        return go(f.rowIndex, ctrl ? cols - 1 : f.colIndex + 1, e.shiftKey, 1);
      case 'PageDown':
        return go(f.rowIndex + pageRows, f.colIndex, e.shiftKey);
      case 'PageUp':
        return go(f.rowIndex - pageRows, f.colIndex, e.shiftKey);
      case 'Home':
        return ctrl ? go(0, f.colIndex, e.shiftKey) : go(f.rowIndex, g.firstDataCol(), e.shiftKey);
      case 'End':
        return ctrl ? go(rows - 1, f.colIndex, e.shiftKey) : go(f.rowIndex, cols - 1, e.shiftKey);
      case 'Tab':
        e.preventDefault();
        return g.select.moveTab(e.shiftKey);
      case 'Enter':
        e.preventDefault();
        if (g.pivot.active && g.opts.pivotDrillDown && !e.shiftKey && !ctrl)
          if (g.pivot.drillDown(node, col.colId)) return;
        if (node.group) return g.view.toggleNode(node);
        // the + of `responsive` opens and closes like a button
        if (detail && col.special === 'expand') return void g.details.set(node);
        // the error row of lazy tree children: Enter tries again
        if (node.loading && node.parent?.childrenState === 'error')
          return g.treeLoader.load(node.parent);
        // full-row editing and the form open the row, checkbox included
        if (col.type === 'boolean' && editable && (g.opts.editType ?? 'cell') === 'cell')
          return void toggleBool();
        if (!g.editing.start(f.rowIndex, f.colIndex)) go(step(e.shiftKey ? -1 : 1), f.colIndex);
        return;
      case 'Escape':
        if (g.selection.isMulti) go(f.rowIndex, f.colIndex);
        return;
      case ' ':
        if (detail && col.special === 'expand') {
          e.preventDefault();
          return void g.details.set(node);
        }
        if (col.special === 'check' || (g.opts.checkboxColumn && e.shiftKey)) {
          e.preventDefault();
          return g.select.selectNodes(node.group ? node.group.leaves : [node], undefined, true);
        }
        if (col.type === 'boolean' && editable) {
          e.preventDefault();
          return void toggleBool();
        }
        break;
    }

    // typing a character starts editing with that character (a drop-down: on the first
    // choice it begins)
    const typable = col.type !== 'boolean' && col.type !== 'date';
    if (key.length === 1 && !ctrl && !e.altKey && editable && typable) {
      e.preventDefault();
      g.editing.start(f.rowIndex, f.colIndex, key);
    } else if (key.length === 1 && !ctrl && !e.altKey && typable && key !== ' ') {
      g.protection.check(f.rowIndex, f.colIndex, 'edit');
    }
  }

  /** Display index of the row's group row or tree parent (the nearest row above it a level up), or -1. */
  private parentRow(rowIndex: number): number {
    const rows = this.g.display.rows;
    const level = rows[rowIndex]?.level ?? 0;
    for (let i = rowIndex - 1; i >= 0; i--) if (rows[i].level < level) return i;
    return -1;
  }

  // ---- notes and cell formats: kept apart so key bindings can take them over

  /**
   * Shift+F2 opens the note editor (`notes`); Ctrl+B / I / U toggle bold, italic and underline
   * on the range (`userFormatting`). True when the key was handled.
   */
  private cellMetaKey(
    e: KeyboardEvent,
    key: string,
    ctrl: boolean,
    node: RowNode<T> | undefined,
    col: Column<T> | undefined,
  ): boolean {
    const { g } = this;
    if (!node || !col?.isData || node.group || node.pinned || node.loading) return false;
    if (
      g.opts.notes &&
      g.protection.allows('allowNotes') &&
      key === 'F2' &&
      e.shiftKey &&
      !ctrl &&
      !e.altKey
    ) {
      const notes = g.maybe('noteEditor');
      if (!notes) return false;
      e.preventDefault();
      notes.open(node.id, col.colId);
      return true;
    }
    const style = ({ b: 'bold', i: 'italic', u: 'underline' } as const)[key.toLowerCase()];
    if (g.opts.userFormatting && style && ctrl && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      g.formats.toggle(style);
      return true;
    }
    return false;
  }

  /**
   * Shift+F10 or the menu key: the cell menu of the focused cell, under it, as a right click
   * there would open it. True when the grid (or a `cellContextMenu` handler) took the key;
   * with nothing to show the key is left to the browser.
   */
  private menuKey(
    e: KeyboardEvent,
    key: string,
    ctrl: boolean,
    rowIndex: number,
    colIndex: number,
  ): boolean {
    const { g } = this;
    if (ctrl || e.altKey) return false;
    if (!(key === 'ContextMenu' && !e.shiftKey) && !(key === 'F10' && e.shiftKey)) return false;
    const cell = g.body.visibleCell(rowIndex, colIndex);
    const box = cell?.getBoundingClientRect();
    const x = box ? box.left : 0;
    const y = box ? box.bottom : 0;
    const menu = new MouseEvent('contextmenu', { clientX: x, clientY: y, cancelable: true });
    if (!openCellMenu(g, rowIndex, colIndex, menu, x, y)) return false;
    e.preventDefault();
    return true;
  }

  /** Runs the first `registerShortcut` handler for this key. True when it took the key. */
  private runShortcut(e: KeyboardEvent): boolean {
    return runShortcut(this.g, e, false);
  }

  /** Runs a cell action; false when it does not apply here and the key goes on as a plain key. */
  private run(action: KeyAction, e: KeyboardEvent): boolean | void {
    const { g } = this;
    switch (action) {
      case 'find':
      case 'replace': {
        const finder = g.maybe('find');
        if (!finder?.enabled) return;
        e.preventDefault();
        return finder.open(action === 'replace');
      }
      case 'undo':
        e.preventDefault();
        return g.edits.undo();
      case 'redo':
        e.preventDefault();
        return g.edits.redo();
      case 'selectAll':
        if (!g.opts.enableRangeSelection) return;
        e.preventDefault();
        return g.select.selectAllCells();
      case 'clear':
        e.preventDefault();
        return g.edits.clearRange();
      case 'edit': {
        e.preventDefault();
        const f = g.selection.focus ?? { rowIndex: 0, colIndex: g.firstDataCol() };
        // a locked cell of a protected sheet says why it does not open
        if (!g.editing.start(f.rowIndex, f.colIndex))
          g.protection.check(f.rowIndex, f.colIndex, 'edit');
        return;
      }
      case 'openLink': {
        const f = g.selection.focus;
        if (!f || !openCellLink(g, f.rowIndex, f.colIndex)) return false;
        e.preventDefault();
        return;
      }
      case 'fillDown':
      case 'fillRight':
        // Ctrl+D / Ctrl+R stay the browser's outside spreadsheet mode
        if (!g.opts.spreadsheet || !g.selection.range) return;
        e.preventDefault();
        g.edits.fillAlong(action === 'fillDown' ? 'down' : 'right');
        return;
      case 'fillSeries':
        if (!g.selection.range) return;
        e.preventDefault();
        g.edits.fillSeries();
        return;
      case 'moveRowsUp':
      case 'moveRowsDown':
        // only where rows can be dragged here; elsewhere Alt+Shift+arrows keep their old work
        if (!g.columns.all.some((c) => c.def.rowDrag) || !g.canMoveRows) return false;
        e.preventDefault();
        g.data.moveFocusedRows(action === 'moveRowsUp' ? 'up' : 'down');
        return;
      case 'smartPaste': {
        if (!g.smartPaste.enabled) return;
        // Ctrl+Shift+V is also the browser's paste: its paste event brings the text without
        // asking for clipboard access (ClipboardHandler); other keys read the clipboard
        const ctrl = e.ctrlKey || e.metaKey;
        if (ctrl && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'v') {
          g.smartPaste.arm();
          return;
        }
        e.preventDefault();
        void g.smartPaste.run();
        return;
      }
      case 'copy':
      case 'cut':
      case 'paste': {
        // the browser's own keys: its copy / cut / paste event follows (ClipboardHandler)
        const ctrl = e.ctrlKey || e.metaKey;
        if (ctrl && !e.altKey && !e.shiftKey && NATIVE_CLIPBOARD[e.key.toLowerCase()] === action)
          return;
        if (!g.opts.enableClipboard || !g.selection.range) return;
        e.preventDefault();
        if (action === 'paste') void g.clipboard.pasteFromSystem();
        else void g.clipboard.copySelection(action === 'cut');
        return;
      }
    }
  }
}
