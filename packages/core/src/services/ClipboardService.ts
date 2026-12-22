import type { CellFormat, RichTextRun, RowData, RowNode } from '../types';
import type { Column, ColumnModel } from '../model/ColumnModel';
import type { GridCore } from '../core/GridCore';
import { toEventChanges, type CellUpdate } from './EditService';
import { parseDelimited, toDelimited } from '../export/delimited';
import { toDate, toDateInputValue, toSerial } from '../utils/value';
import { cleanRuns, isRichText, plainValue, richValue } from '../utils/richText';
import { formulaRuntime } from '../formula/host';
import { matchesText, type ClipboardHtml, type ClipboardHtmlCell } from '../export/clipboardHtml';
import { columnNumFmt } from '../export/numFmt';

/**
 * The typed formulas of a copy, by copied row and column (null: a value), and where each cell
 * lay on its sheet. A cut keeps where each cell lies on its sheet too (`place`, asked at paste
 * time), so a paste into another sheet can point the references to it at the cell it goes to.
 */
interface CopiedFormulas {
  text: string;
  cut: boolean;
  cells: Array<
    Array<{
      formula: string | null;
      at: { row: number; col: number } | null;
      place?: () => { row: number; col: number } | null;
    }>
  >;
}

/**
 * The last copy made in any grid of the page, with its formulas. The clipboard holds one copy,
 * so a copy in another grid replaces it: a paste of the same text into a grid linked to the
 * source as a sheet of the same workbook writes the formulas, any other grid takes the text.
 */
let lastCopy: { from: ClipboardService<RowData>; copied: CopiedFormulas | null } | null = null;

/**
 * Copy and paste as tab-separated text (the format Excel and Google Sheets use), with an HTML
 * table beside it that carries the cells' formats.
 */
export class ClipboardService<T> {
  /** The grid's last copy, pasted when the system clipboard cannot be read. */
  private last: string | null = null;
  /** The HTML of the grid's last copy. */
  private lastHtml: string | null = null;

  /**
   * The typed formulas of this grid's copy while it is the last one made. A paste of the same
   * text writes them with their relative references moved; a cut moves them unchanged, as in
   * Excel.
   */
  private get copied(): CopiedFormulas | null {
    return lastCopy?.from === this ? lastCopy.copied : null;
  }
  private set copied(value: CopiedFormulas | null) {
    // the copying grid's row type does not matter to a paste: it reads only the grid's
    // identity and its column model's sheet links and names
    lastCopy = { from: this as ClipboardService<RowData>, copied: value };
  }

  constructor(readonly g: GridCore<T>) {}

  /** Forgets this grid's copy (the grid is destroyed). */
  dispose(): void {
    if (lastCopy?.from === this) lastCopy = null;
  }

  /**
   * Remembers a copy made with Ctrl+C / Ctrl+X (the browser already put it on the clipboard),
   * with the formulas of the selected range.
   */
  remember(text: string, cut = false, html: string | null = null): void {
    this.last = text;
    this.lastHtml = html;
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
        let place: (() => { row: number; col: number } | null) | undefined;
        if (cut && node && !node.group) {
          const row = node.data;
          place = () => g.columns.sheetPlace(col, row);
        }
        line.push({ formula, at: formula ? g.columns.sheetPlace(col, node.data) : null, place });
      }
      cells.push(line);
    }
    // a cut is kept without formulas too: references in other sheets may point at its cells
    return any || cut ? { text: sameText(text), cut, cells } : null;
  }

  /**
   * Puts text (and HTML beside it, where the browser takes both) on the system clipboard;
   * falls back to `execCommand` where the API is missing.
   */
  async write(text: string, html: string | null = null): Promise<void> {
    this.last = text;
    this.lastHtml = html;
    try {
      // the clipboard is written before any await: Safari allows it only in the key's handler
      if (html && canWriteBoth() && (await this.writeBoth(text, html))) return;
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard API');
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
      document.body.appendChild(area);
      area.select();
      // the copy event of execCommand takes the HTML too
      const onCopy = (e: ClipboardEvent) => {
        if (!html || !e.clipboardData) return;
        e.clipboardData.setData('text/plain', text);
        e.clipboardData.setData('text/html', html);
        e.preventDefault();
      };
      document.addEventListener('copy', onCopy, true);
      try {
        document.execCommand?.('copy');
      } catch {
        // no clipboard at all: the grid's own copy is still kept for pasting
      }
      document.removeEventListener('copy', onCopy, true);
      area.remove();
      this.g.grid.focus({ preventScroll: true });
    }
  }

  /** Writes text and HTML as one clipboard item. False when the browser refuses. */
  private async writeBoth(text: string, html: string): Promise<boolean> {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': new Blob([text], { type: 'text/plain' }),
          'text/html': new Blob([html], { type: 'text/html' }),
        }),
      ]);
      return true;
    } catch {
      // refused (or HTML not taken): the text alone, as before
      return false;
    }
  }

  /**
   * Copies the selected range to the system clipboard (`copySelection`, a rebound copy key).
   * With `cut` the range is cleared too. Resolves to the copied text ('' with no selection).
   */
  async copySelection(cut: boolean): Promise<string> {
    const { g } = this;
    if (!g.selection.range) return '';
    if (cut && this.cutRefused()) return '';
    const range = { ...g.selection.range };
    const text = this.getSelectionText();
    const html = this.copyHtml();
    const copied = this.captureFormulas(text, cut);
    await this.write(text, html);
    this.copied = copied;
    if (cut) g.edits.clearRange();
    g.events.emit('copy', { range, text, cut });
    return text;
  }

  /**
   * A cut over a locked cell of a protected sheet is refused whole, as Excel refuses it: the
   * cells would be copied but not cleared. True (and the user told) when refused.
   */
  cutRefused(): boolean {
    const { g } = this;
    const locked = g.selection.range && g.protection.firstBlocked(g.selection.range);
    if (locked) g.protection.refuse('cut', locked.node, locked.col);
    return !!locked;
  }

  /** Pastes the system clipboard (or the grid's last copy) at the selection. */
  async pasteFromSystem(): Promise<boolean> {
    const got = await this.readRich();
    if (got === null) return false;
    this.paste(got.text, got.html);
    return true;
  }

  /**
   * The system clipboard's text (and HTML, when formats are pasted), or the grid's last copy
   * when it cannot be read.
   */
  async readRich(): Promise<{ text: string; html: string | null } | null> {
    if (this.wantsFormats() || this.wantsMerges()) {
      try {
        const items = navigator.clipboard?.read ? await navigator.clipboard.read() : null;
        const item = items?.find((i) => i.types.includes('text/plain'));
        if (item) {
          const text = await (await item.getType('text/plain')).text();
          const html = item.types.includes('text/html')
            ? await (await item.getType('text/html')).text()
            : null;
          return { text, html };
        }
      } catch {
        // refused, or no read(): the text alone
      }
    }
    const text = await this.read();
    return text === null ? null : { text, html: text === this.last ? this.lastHtml : null };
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

  /** True when a paste takes the formats of the clipboard's HTML (`pasteFormats`). */
  wantsFormats(): boolean {
    return !!this.g.opts.pasteFormats;
  }

  /** True when a paste takes the merged areas of the clipboard's HTML (`pasteMerges`). */
  wantsMerges(): boolean {
    return !!this.g.opts.pasteMerges;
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
    return String(plainValue(v));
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

  /**
   * The selected range as an HTML table with the cells' formats, beside the text on the
   * clipboard: Excel, Calc and Sheets take bold, colors, fill, alignment, borders, fonts and
   * number formats (`mso-number-format`, numbers as `x:num`) from it, and merged areas as
   * `colspan` / `rowspan`. '' with no selection.
   */
  getSelectionHtml(): string {
    const { g } = this;
    const { toClipboardHtml } = g.need('clipboardHtml');
    const r = g.selection.range;
    if (!r) return '';
    const dataCols = (from: number, to: number) => {
      let n = 0;
      for (let c = from; c <= to; c++) if (g.columns.displayed[c]?.isData) n++;
      return n;
    };
    const out: ClipboardHtmlCell[][] = [];
    for (let i = r.startRow; i <= r.endRow; i++) {
      const node = g.display.rows[i];
      const line: ClipboardHtmlCell[] = [];
      for (let c = r.startCol; c <= r.endCol; c++) {
        const col = g.columns.displayed[c];
        if (!col?.isData) continue;
        if (node.group) {
          line.push({ text: col === g.treeColumn ? node.group.label : '' });
          continue;
        }
        const box = g.sheetSvc.boxAt(i, c);
        if (box && (box.r0 !== i || box.c0 !== c)) {
          // under a merged area: no cell of its own when the area starts in the copy
          line.push({ text: '', covered: box.r0 >= r.startRow && box.c0 >= r.startCol });
          continue;
        }
        if (g.isCovered(i, c)) {
          line.push({ text: '' });
          continue;
        }
        const cell = this.htmlCell(col, node);
        if (box) {
          cell.rowSpan = Math.min(box.r1, r.endRow) - i + 1;
          cell.colSpan = dataCols(c, Math.min(box.c1, r.endCol));
        }
        line.push(cell);
      }
      out.push(line);
    }
    return toClipboardHtml(out);
  }

  /** The HTML a copy puts next to the text: none without the rich clipboard module. */
  copyHtml(): string | null {
    return this.g.modules.has('clipboardHtml') ? this.getSelectionHtml() : null;
  }

  /**
   * A copied cell: its text, its format, and its number for Excel (`x:num`). The column's
   * number format and the number go along only without a `formatter` (whose text Excel would
   * otherwise not show) or when the cell has a number format of its own.
   */
  private htmlCell(col: Column<T>, node: RowNode<T>): ClipboardHtmlCell {
    const text = this.copyText(col, node);
    const own = this.g.formats.of(node, col.colId);
    const format: CellFormat = { ...own };
    if (!format.align && col.def.align) format.align = col.def.align;
    const plain = !col.def.formatter && !col.labelled;
    if (!format.numberFormat && plain) {
      const code = columnNumFmt(col);
      if (code) format.numberFormat = code;
    }
    const cell: ClipboardHtmlCell = { text, format };
    const v0 = col.valueOf(node);
    // rich text goes along as its runs, where the cell draws them
    if (isRichText(v0) && !col.def.formatter && !col.labelled) cell.runs = cleanRuns(v0);
    if (plain || own?.numberFormat) {
      const v = col.valueOf(node);
      if (col.type === 'number' && typeof v === 'number' && Number.isFinite(v)) cell.num = v;
      else if (col.type === 'date' && v !== null && v !== undefined && v !== '') {
        const d = toDate(v);
        if (d) cell.num = toSerial(d);
      }
    }
    return cell;
  }

  /**
   * Pastes tab-separated text at the selection. A single value fills the whole range. With
   * `html` (the clipboard's HTML) whose cells hold the same texts: with `pasteFormats` the
   * cells also take the formats the HTML gives them (and columns with `richText` the runs of
   * cells formatted in part), with `pasteMerges` its merged areas become merged cells.
   */
  paste(text: string, html: string | null = null): void {
    const { g } = this;
    const r = g.selection.range;
    if (!r) return;
    const parsed = parseDelimited(text);
    const withFormats = this.wantsFormats();
    const read =
      html && (withFormats || this.wantsMerges()) && g.modules.has('clipboardHtml')
        ? g.need('clipboardHtml').parseClipboardHtml(html)
        : null;
    const matched = read && matchesText(read, parsed) ? read : null;
    const formats = withFormats && matched ? matched.formats : null;
    const richText =
      withFormats && matched
        ? richTextOf(matched, parsed, g.need('clipboardHtml').alignRuns)
        : null;
    const merges = this.wantsMerges() && matched?.merges.length ? matched.merges : null;
    const ask: {
      range: typeof r;
      data: string[][];
      formats: (CellFormat | null)[][] | null;
      richText: (RichTextRun[] | null)[][] | null;
      merges: ClipboardHtml['merges'] | null;
    } = {
      range: { ...r },
      data: parsed,
      formats,
      richText,
      merges,
    };
    if (!g.events.ask('beforePaste', ask)) return;
    const data = ask.data;
    const pastedFormats = ask.formats;
    const pastedRuns = ask.richText;
    const dataCols: number[] = [];
    for (let c = r.startCol; c < g.columns.displayed.length; c++) {
      if (g.columns.displayed[c].isData) dataCols.push(c);
    }
    const single = data.length === 1 && data[0].length === 1;
    const rowCount = single ? r.endRow - r.startRow + 1 : data.length;
    const targetCols = single
      ? dataCols.filter((c) => c <= r.endCol)
      : dataCols.slice(0, Math.max(...data.map((d) => d.length)));
    // a table's merged areas, over the cells it goes to (not when one value fills a range)
    const areas = !single && targetCols.length ? (ask.merges ?? []) : [];

    // the grid's own copy, or one made in another sheet of its workbook, unchanged by a
    // beforePaste handler: formulas go in as formulas
    const source = data === parsed ? this.formulaSource(text) : null;
    const own = source?.copied ?? null;
    let lastRow = r.startRow;
    let changes: ReturnType<typeof g.edits.apply> = [];
    let formattedAny = false;
    const run = () => {
      const items: CellUpdate<T>[] = [];
      const formatted: Array<{ rowId: string; colId: string; format: CellFormat | null }> = [];
      // a cut from another sheet of the workbook: where each cut cell goes, in sheet places
      const moves: Array<{ from: { row: number; col: number }; to: { row: number; col: number } }> =
        [];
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
          let value =
            from?.formula && col.def.formulas
              ? own!.cut
                ? source!.cut(from.formula)
                : g.columns.moveFormula(from.formula, from.at, g.columns.sheetPlace(col, node.data))
              : col.parse(cellText, node.data);
          // a cell formatted in part keeps its runs in a column that keeps rich text
          const runs = col.def.richText
            ? single
              ? pastedRuns?.[0]?.[0]
              : pastedRuns?.[i]?.[j]
            : null;
          if (runs && typeof value === 'string' && runs.map((x) => x.text).join('') === value)
            value = richValue(runs);
          items.push({ node, col, value });
          // formats replace the cell's, as a paste from Excel does: a cell without one clears
          // it. HTML says nothing of locking: the cell stays as locked as it was
          if (pastedFormats && g.protection.allows('allowFormatCells')) {
            const format = (single ? pastedFormats[0]?.[0] : pastedFormats[i]?.[j]) ?? null;
            const unlocked = g.protection.isLocked(node, col.colId) ? null : { locked: false };
            formatted.push({
              rowId: String(node.id),
              colId: col.colId,
              format: unlocked ? { ...format, ...unlocked } : format,
            });
          }
          if (own?.cut && source!.model && from?.place && (!single || (i === 0 && j === 0))) {
            const was = from.place();
            const now = g.columns.sheetPlace(col, node.data);
            if (was && now) moves.push({ from: was, to: now });
          }
        });
      }
      formattedAny = formatted.length > 0;
      // values and formats are one undo step
      const write = () => {
        if (!formatted.length) return (changes = g.edits.apply(items, 'paste')).length > 0;
        g.history.batch(() => {
          changes = g.edits.apply(items, 'paste');
          g.formats.replace(formatted, 'paste');
        });
        return true;
      };
      const sheet = moves.length ? g.maybe('sheet') : undefined;
      if (sheet) sheet.pasteCut(source!.model!, moves, write);
      else write();
    };
    if (ask.merges && !single && targetCols.length) {
      // the cells pasted over lose their merged areas and take the table's, as in Excel; the
      // values, formats and areas are one undo step
      const last = Math.min(r.startRow + rowCount, g.display.rows.length) - 1;
      g.history.batch(() => {
        g.sheetSvc.unmerge({
          startRow: r.startRow,
          endRow: last,
          startCol: targetCols[0],
          endCol: targetCols[targetCols.length - 1],
        });
        run();
        for (const a of areas) {
          if (a.row >= rowCount || a.col >= targetCols.length) continue;
          const rowIndex = r.startRow + a.row;
          const node = g.display.rows[rowIndex];
          const col = g.columns.displayed[targetCols[a.col]];
          if (!node || !col || !g.isEditable(node, col, rowIndex)) continue;
          const area = {
            startRow: rowIndex,
            endRow: Math.min(rowIndex + a.rowSpan - 1, last),
            startCol: targetCols[a.col],
            endCol: targetCols[Math.min(a.col + a.colSpan - 1, targetCols.length - 1)],
          };
          if (area.endCol - area.startCol > a.colSpan - 1) continue; // other columns between
          g.sheetSvc.merge(area);
        }
      });
      g.edits.emitHistory();
    } else {
      run();
      if (formattedAny) g.edits.emitHistory();
    }
    // locked cells of a protected sheet were skipped: say so
    const locked = g.protection.firstBlocked({
      startRow: r.startRow,
      endRow: r.startRow + rowCount - 1,
      startCol: targetCols[0] ?? r.startCol,
      endCol: targetCols[targetCols.length - 1] ?? r.startCol,
    });
    if (locked) g.protection.refuse('paste', locked.node, locked.col);
    // a cut is pasted once with its formulas; pasting it again pastes the text
    if (own?.cut) lastCopy = null;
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

  /**
   * The copy whose formulas a paste of `text` writes: this grid's own, or one made in a grid
   * linked to this one as a sheet of the same workbook. A copied formula moves its relative
   * references by the distance between the cells, and those without a sheet name then read
   * this sheet, as in Excel. `cut` gives a cut formula as written here: unchanged from this
   * grid; from another sheet, its references without a sheet name get the source sheet's, so
   * they still read the cells they read there (Excel does the same).
   */
  private formulaSource(text: string): {
    copied: CopiedFormulas;
    cut: (formula: string) => string;
    /** The source sheet, when it is another sheet of this grid's workbook. */
    model?: ColumnModel<RowData>;
  } | null {
    const copy = lastCopy;
    if (!copy?.copied || sameText(text) !== copy.copied.text) return null;
    if (copy.from === this) return { copied: copy.copied, cut: (f) => f };
    const links = this.g.columns.links;
    const model = copy.from.g.columns;
    const name = links && model.links === links ? links.nameOf?.(model) : undefined;
    if (name === undefined) return null;
    return {
      copied: copy.copied,
      model,
      cut: (f) =>
        `=${formulaRuntime().rewriteReferences(
          f.slice(1),
          (ref) => (ref.sheet === undefined ? { ...ref, sheet: name } : null),
          model.isFieldName,
        )}`,
    };
  }
}

/**
 * The runs of the pasted cells formatted in part, laid over the cells' texts as the
 * tab-separated text has them; null when no cell has any.
 */
function richTextOf(
  html: ClipboardHtml,
  data: string[][],
  alignRuns: typeof import('../export/clipboardHtml').alignRuns,
): (RichTextRun[] | null)[][] | null {
  let any = false;
  const out = data.map((line, r) =>
    line.map((text, c) => {
      const pieces = html.runs[r]?.[c];
      const runs = pieces ? alignRuns(text, pieces) : null;
      if (runs) any = true;
      return runs;
    }),
  );
  return any ? out : null;
}

/** True where the clipboard API takes several types in one item (`ClipboardItem`). */
function canWriteBoth(): boolean {
  return typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write;
}

/** Copied text as compared with pasted text: the clipboard may change line ends. */
function sameText(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
}
