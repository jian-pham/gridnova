import type { RowNode } from '../types';
import type { Column } from '../model/ColumnModel';
import type { GridCore } from '../core/GridCore';
import { toEventChanges, type CellUpdate } from './EditService';
import { parseDelimited, toDelimited } from '../export/delimited';
import { toDateInputValue } from '../utils/value';

/** Copy and paste as tab-separated text (the format Excel and Google Sheets use). */
export class ClipboardService<T> {
  /** The grid's last copy, pasted when the system clipboard cannot be read. */
  private last: string | null = null;
  /**
   * The typed formulas of the grid's last copy, by copied row and column (null: a value), and
   * where each cell lay on the sheet. A paste of the same text writes them with their
   * relative references moved; a cut moves them unchanged, as in Excel.
   */
  private copied: {
    text: string;
    cut: boolean;
    cells: Array<Array<{ formula: string | null; at: { row: number; col: number } | null }>>;
  } | null = null;

  constructor(private readonly g: GridCore<T>) {}

  /**
   * Remembers a copy made with Ctrl+C / Ctrl+X (the browser already put it on the clipboard),
   * with the formulas of the selected range.
   */
  remember(text: string, cut = false): void {
    this.last = text;
    this.copied = this.captureFormulas(text, cut);
  }

  /** The typed formulas of the selected range, laid out as `getSelectionText` lays out text. */
  private captureFormulas(text: string, cut: boolean): ClipboardService<T>['copied'] {
    const { g } = this;
    const r = g.selection.range;
    if (!r) return null;
    let any = false;
    const cells: NonNullable<ClipboardService<T>['copied']>['cells'] = [];
    for (let i = r.startRow; i <= r.endRow; i++) {
      const node = g.display.rows[i];
      const line: (typeof cells)[number] = [];
      for (let c = r.startCol; c <= r.endCol; c++) {
        const col = g.columns.displayed[c];
        if (!col?.isData) continue;
        const raw = node && !node.group && !g.isCovered(i, c) ? col.getRaw(node.data) : null;
        const formula = col.isFormulaText(raw) ? raw : null;
        if (formula) any = true;
        line.push({ formula, at: formula ? g.columns.sheetPlace(col, node.data) : null });
      }
      cells.push(line);
    }
    return any ? { text: sameText(text), cut, cells } : null;
  }

  /** Puts text on the system clipboard; falls back to `execCommand` where the API is missing. */
  async write(text: string): Promise<void> {
    this.last = text;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard API');
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand?.('copy');
      } catch {
        // no clipboard at all: the grid's own copy is still kept for pasting
      }
      area.remove();
      this.g.grid.focus({ preventScroll: true });
    }
  }

  /**
   * Copies the selected range to the system clipboard (`copySelection`, a rebound copy key).
   * With `cut` the range is cleared too. Resolves to the copied text ('' with no selection).
   */
  async copySelection(cut: boolean): Promise<string> {
    const { g } = this;
    if (!g.selection.range) return '';
    const range = { ...g.selection.range };
    const text = this.getSelectionText();
    const copied = this.captureFormulas(text, cut);
    await this.write(text);
    this.copied = copied;
    if (cut) g.edits.clearRange();
    g.events.emit('copy', { range, text, cut });
    return text;
  }

  /** Pastes the system clipboard (or the grid's last copy) at the selection. */
  async pasteFromSystem(): Promise<boolean> {
    const text = await this.read();
    if (text === null) return false;
    this.paste(text);
    return true;
  }

  /** The system clipboard text, or the grid's last copy when it cannot be read. */
  async read(): Promise<string | null> {
    try {
      if (navigator.clipboard?.readText) return await navigator.clipboard.readText();
    } catch {
      // refused by the user or the browser
    }
    return this.last;
  }

  /** True when a copy / paste event should go to the grid. */
  isActive(): boolean {
    const { g } = this;
    return (
      g.opts.enableClipboard &&
      !g.editing.current &&
      document.activeElement === g.grid &&
      !!g.selection.range
    );
  }

  private copyText(col: Column<T>, node: RowNode<T>): string {
    const v = col.valueOf(node);
    if (v === null || v === undefined) return '';
    if (col.def.formatter)
      return col.format(v, this.g.cellParams(node, col, -1), this.g.opts.locale);
    if (col.type === 'date') return toDateInputValue(v);
    if (col.labelled) return col.labelOf(v, node.group ? undefined : node.data);
    return String(v);
  }

  /** The selected range as tab-separated text. */
  getSelectionText(): string {
    const { g } = this;
    const r = g.selection.range;
    if (!r) return '';
    const out: string[][] = [];
    for (let i = r.startRow; i <= r.endRow; i++) {
      const node = g.display.rows[i];
      const line: string[] = [];
      for (let c = r.startCol; c <= r.endCol; c++) {
        const col = g.columns.displayed[c];
        if (!col?.isData) continue;
        if (node.group) line.push(col === g.treeColumn ? node.group.label : '');
        // cells under a row span or a merged area copy blank, as merged cells do in a spreadsheet
        else if (g.isCovered(i, c)) line.push('');
        else line.push(this.copyText(col, node));
      }
      out.push(line);
    }
    return toDelimited(out);
  }

  /** Pastes tab-separated text at the selection. A single value fills the whole range. */
  paste(text: string): void {
    const { g } = this;
    const r = g.selection.range;
    if (!r) return;
    const parsed = parseDelimited(text);
    const ask = { range: { ...r }, data: parsed };
    if (!g.events.ask('beforePaste', ask)) return;
    const data = ask.data;
    const dataCols: number[] = [];
    for (let c = r.startCol; c < g.columns.displayed.length; c++) {
      if (g.columns.displayed[c].isData) dataCols.push(c);
    }
    const single = data.length === 1 && data[0].length === 1;
    const rowCount = single ? r.endRow - r.startRow + 1 : data.length;
    const targetCols = single
      ? dataCols.filter((c) => c <= r.endCol)
      : dataCols.slice(0, Math.max(...data.map((d) => d.length)));

    // the grid's own copy, unchanged by a beforePaste handler: formulas go in as formulas
    const own =
      this.copied && data === parsed && sameText(text) === this.copied.text ? this.copied : null;
    const items: CellUpdate<T>[] = [];
    let lastRow = r.startRow;
    for (let i = 0; i < rowCount; i++) {
      const rowIndex = r.startRow + i;
      const node = g.display.rows[rowIndex];
      if (!node) break;
      lastRow = rowIndex;
      targetCols.forEach((ci, j) => {
        const cellText = single ? data[0][0] : data[i]?.[j];
        const col = g.columns.displayed[ci];
        if (cellText === undefined || !g.isEditable(node, col, rowIndex)) return;
        const from = own?.cells[single ? 0 : i]?.[single ? 0 : j];
        const value =
          from?.formula && col.def.formulas
            ? own!.cut
              ? from.formula
              : g.columns.moveFormula(from.formula, from.at, g.columns.sheetPlace(col, node.data))
            : col.parse(cellText, node.data);
        items.push({ node, col, value });
      });
    }
    const changes = g.edits.apply(items, 'paste');
    // a cut is pasted once with its formulas; pasting it again pastes the text
    if (own?.cut) this.copied = null;
    if (!single && targetCols.length) {
      g.selection.setRange(
        {
          startRow: r.startRow,
          endRow: lastRow,
          startCol: targetCols[0],
          endCol: targetCols[targetCols.length - 1],
        },
        g.selection.focus ?? undefined,
      );
      g.renderer.paint();
    }
    g.events.emit('paste', { range: { ...g.selection.range! }, changes: toEventChanges(changes) });
  }
}

/** Copied text as compared with pasted text: the clipboard may change line ends. */
function sameText(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
}
