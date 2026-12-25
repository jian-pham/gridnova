import type { CellParams, ColumnDef, ColumnType, PinSide, RowData, SelectOption } from '../types';
import { fromSerial, getPath, isBlank, setPath, toDate, toNumber, toSerial } from '../utils/value';
import { isRichText, plainValue, richTextString } from '../utils/richText';
import type { FormulaReference, FormulaScope } from '../formula/formula';
import { FormulaError, isErrorCode } from '../formula/values';
import { FormulaHost, formulaRuntime } from '../formula/host';
import type { CellAddress } from '../formula/a1';
import type { History } from './History';
import { treeFormatter } from '../editing/treeSelect';
import { fileText } from '../editing/fileInput';
import { secondsToDate, timeOfValue } from '../utils/timeOfDay';
import {
  DEFAULT_INTERVAL_CONTEXT,
  intervalColumn,
  parseIntervalName,
  type IntervalContext,
} from './dateInterval';

/** How `editor: 'datetime'` cells show without a `dateFormat`. */
const DATETIME_FORMAT: Intl.DateTimeFormatOptions = { dateStyle: 'short', timeStyle: 'short' };

/** How `editor: 'time'` cells show without a `dateFormat`: as the locale, or `timeInput.hour12`. */
const TIME_FORMATS = {
  auto: { timeStyle: 'medium' },
  h12: { timeStyle: 'medium', hour12: true },
  h24: { timeStyle: 'medium', hour12: false },
} satisfies Record<string, Intl.DateTimeFormatOptions>;

export type SpecialColumn = 'rownum' | 'status' | 'check' | 'actions' | 'expand' | 'list';

/** The rows cell addresses read, in source order, and a number that changes with the data. */
export interface SheetSource<T> {
  rows(): T[];
  version(): number;
}

/**
 * The other sheets of a workbook, for references such as `Sheet2!B3`: set on each grid's
 * column model by the workbook that links them.
 */
export interface SheetLinks {
  /** @internal The column model of a sheet by name (any case), or undefined. */
  resolve(name: string): ColumnModel<RowData> | undefined;
  /** @internal A number that changes whenever the data of any linked sheet changes. */
  version(): number;
  /** @internal The name of a linked sheet's model, for rewriting references to it. */
  nameOf?<R>(model: ColumnModel<R>): string | undefined;
  /** @internal Every linked sheet's model. */
  models?(): ColumnModel<RowData>[];
  /** The workbook's shared names as defined (name in its own case → formula). */
  getNames?(): Record<string, string>;
  /** @internal Rewrites the references of the workbook's shared names. */
  rewriteNames?(fn: (ref: FormulaReference) => FormulaReference | '#REF!' | null): void;
  /**
   * @internal Keeps the workbook's names as they are now; the function puts them back (for
   * undo).
   */
  saveNames?(): () => void;
  /** Makes every sheet work its formulas out again (after their cells changed in place). */
  recalculate?(): void;
  /**
   * @internal The undo history of a linked sheet's grid, for rewriting the formulas it
   * keeps.
   */
  historyOf?<R>(model: ColumnModel<R>): History | undefined;
  /**
   * @internal A linked sheet's grid's own names (its `names` option): `get` reads them, `set` puts
   * new ones in and into its formulas (undefined: none).
   */
  namesOf?<R>(model: ColumnModel<R>):
    | {
        get(): Record<string, string> | undefined;
        set(names: Record<string, string> | undefined): void;
      }
    | undefined;
}

/**
 * A leaf column, resolved from a ColumnDef: what renderers, callbacks and events get as
 * `column`. Its `def` is the definition merged with `defaultColumn` and its preset; the other
 * members are the column's state now (width, pin, visibility) and how it reads and writes
 * values.
 */
export class Column<T = RowData> {
  /** The column's id: `colId`, else `field`, else the header, made unique. */
  readonly colId: string;
  /** The column definition, merged with the grid's `defaultColumn` and the column's preset. */
  readonly def: ColumnDef<T>;
  /** Header groups this column sits under, outermost first. */
  readonly groups: ColumnDef<T>[];
  /** The current width in pixels, after `flex` and `fitColumns`. */
  width: number;
  /** The width the column asks for, before `fitColumns` grows it to fill the grid. */
  baseWidth: number;
  /** The side the column is pinned to now; undefined when it scrolls with the rest. */
  pinned: PinSide | undefined;
  /** Hidden by the user, the API or its `hidden` setting (see also `autoHidden`). */
  hidden: boolean;
  /**
   * Hidden by the grid, not the user: a `responsive` column that does not fit, or the +
   * column while nothing is hidden. Not part of the saved state.
   */
  autoHidden = false;
  /**
   * Set on the columns the grid adds itself: row numbers (`rownum`), row status, the
   * selection check box, row actions, the `responsive` + column, the list view. Undefined on
   * data columns.
   */
  readonly special?: SpecialColumn;
  /** Set by the layout: x offset inside its pane. */
  left = 0;
  /**
   * Set once the width was chosen (resized by hand, `setColumnWidth`, autosize, saved state):
   * neither `flex` nor `fitColumns` change it from then on.
   */
  flexLocked = false;
  /** @internal The model this column belongs to: formulas look up other columns there. */
  model?: ColumnModel<T>;
  /**
   * Set by `ColumnModel.refresh`: a collapsible header group above the column is open and the
   * column shows only while it is closed (`columnGroupShow`), or the other way round.
   */
  groupCollapsed = false;
  /** Set by `inferTypes` for a column without `type`. */
  inferredType?: ColumnType;

  constructor(def: ColumnDef<T>, colId: string, groups: ColumnDef<T>[], special?: SpecialColumn) {
    this.def = def;
    this.colId = colId;
    this.groups = groups;
    this.special = special;
    this.width = this.baseWidth = def.width ?? 120;
    this.pinned = def.pinned;
    this.hidden = !!def.hidden;
  }

  /** The definition's `field`. */
  get field(): string | undefined {
    return this.def.field;
  }
  /** The header text: `header`, else `field`, else empty. */
  get header(): string {
    return this.def.header ?? this.def.field ?? '';
  }
  /** The type the column works with: `type`, else the one `inferTypes` found, else `'text'`. */
  get type(): ColumnType {
    return this.def.type ?? this.inferredType ?? 'text';
  }
  /** The definition's `minWidth`, else 40. */
  get minWidth(): number {
    return this.def.minWidth ?? 40;
  }
  /** The definition's `maxWidth`, else 2000. */
  get maxWidth(): number {
    return this.def.maxWidth ?? 2000;
  }
  /** True for a column of the definitions, false for one the grid adds (`special`). */
  get isData(): boolean {
    return !this.special;
  }

  /** The value a row shows: a parent's total (tree `aggregateParents`) or `getValue`. */
  valueOf(node: { data: T; aggregates?: Record<string, unknown> }): unknown {
    const agg = node.aggregates;
    return agg && this.colId in agg ? agg[this.colId] : this.getValue(node.data);
  }

  /**
   * The value the column shows for a row: the `formula` result, else the value read through
   * `valueGetter` or `field` (a typed formula worked out, a spilled value in an empty cell).
   */
  getValue(row: T): unknown {
    if (this.def.formula !== undefined)
      return this.fromFormula(this.evaluate(this.def.formula, row));
    const raw = this.getRaw(row);
    if (this.isFormulaText(raw)) return this.fromFormula(this.evaluate(raw.slice(1), row));
    // an empty cell may show a value spilled from a formula above or to the left
    if (isBlank(raw) && this.model?.mayHaveSpills) {
      const spilled = this.model.spilledValue(this, row);
      if (spilled !== undefined) return this.fromFormula(spilled);
    }
    return raw;
  }

  /**
   * A formula result as the column shows it. With `dateSerials` a number in a date column is
   * a serial date (45292 is 2024-01-01) and a date in a number column its serial number.
   */
  private fromFormula(v: unknown): unknown {
    if (!this.model?.formulas.serialDates) return v;
    if (this.type === 'date' && typeof v === 'number' && Number.isFinite(v)) return fromSerial(v);
    if (this.type === 'number' && v instanceof Date) return toSerial(v);
    return v;
  }

  private formatCache?: {
    locale?: string;
    numberFormat: unknown;
    dateFormat: unknown;
    number: Intl.NumberFormat;
    date: Intl.DateTimeFormat;
    dates: Map<string | number, string>;
    numbers: Map<number, string>;
  };
  /** The date format of a `datetime` or `time` editor's column that sets none. */
  private defaultDateFormat(): Intl.DateTimeFormatOptions | undefined {
    if (this.def.editor === 'datetime') return DATETIME_FORMAT;
    if (this.def.editor !== 'time') return undefined;
    const h12 = this.def.timeInput?.hour12;
    return TIME_FORMATS[h12 === undefined ? 'auto' : h12 ? 'h12' : 'h24'];
  }

  /**
   * The number and date formatters of this column for a locale, kept while its formats and
   * the locale stay the same: building the lookup key on every cell cost more than formatting.
   */
  formatters(locale?: string): {
    number: Intl.NumberFormat;
    date: Intl.DateTimeFormat;
    dates: Map<string | number, string>;
    numbers: Map<number, string>;
  } {
    const c = this.formatCache;
    const nf = this.def.numberFormat;
    const df = this.def.dateFormat ?? this.defaultDateFormat();
    if (c && c.locale === locale && c.numberFormat === nf && c.dateFormat === df) return c;
    const nKey = `${locale}|${JSON.stringify(nf ?? {})}`;
    let number = numberFormats.get(nKey);
    if (!number) numberFormats.set(nKey, (number = new Intl.NumberFormat(locale, nf)));
    const dKey = `${locale}|${JSON.stringify(df ?? {})}`;
    let date = dateFormats.get(dKey);
    if (!date) dateFormats.set(dKey, (date = new Intl.DateTimeFormat(locale, df)));
    this.formatCache = {
      locale,
      numberFormat: nf,
      dateFormat: df,
      number,
      date,
      dates: new Map(),
      numbers: new Map(),
    };
    return this.formatCache;
  }

  private reader?: { def: ColumnDef<T>; fn: (row: T) => unknown };
  /**
   * `getValue` as a function, for loops over many rows: a plain field reads the property
   * directly, without the checks `getValue` makes for formulas and paths on every call.
   */
  get read(): (row: T) => unknown {
    const def = this.def;
    if (this.reader?.def === def) return this.reader.fn;
    let fn: (row: T) => unknown;
    const field = def.field;
    if (
      def.formula === undefined &&
      !def.formulas &&
      !def.valueGetter &&
      field &&
      !field.includes('.')
    ) {
      const model = this.model;
      fn = (row) => {
        if (row == null) return undefined;
        const v = (row as Record<string, unknown>)[field];
        // an empty cell may hold a spilled value (only once some formula spilled)
        return model?.mayHaveSpills && isBlank(v) ? this.getValue(row) : v;
      };
    } else if (def.formula === undefined && !def.formulas && def.valueGetter) fn = def.valueGetter;
    else fn = (row) => this.getValue(row);
    this.reader = { def, fn };
    return fn;
  }

  /** The stored value, before any typed formula is worked out. */
  getRaw(row: T): unknown {
    if (this.def.valueGetter) return this.def.valueGetter(row);
    return this.def.field ? getPath(row, this.def.field) : undefined;
  }

  /**
   * What the cell holds, for undo and copying: the typed formula (`=B1*2`) when it holds one,
   * else `getValue`. Undo writes this back, so a formula comes back as a formula.
   */
  getStored(row: T): unknown {
    const raw = this.getRaw(row);
    return this.isFormulaText(raw) ? raw : this.getValue(row);
  }

  /** True for a column computed by `formula`. It cannot be edited. */
  get computed(): boolean {
    return this.def.formula !== undefined;
  }

  /** True when `value` is a formula typed into a `formulas` column. */
  isFormulaText(value: unknown): value is string {
    return !!this.def.formulas && typeof value === 'string' && value.length > 1 && value[0] === '=';
  }

  /** Works out a formula (without the leading `=`) against one row. */
  evaluate(formula: string, row: T): unknown {
    const model = this.model;
    if (!model) return '#NAME?';
    return model.evaluate(this, formula, row);
  }

  /** Writes a value into a row: through `valueSetter`, else into `field` (dot paths allowed). */
  setValue(row: T, value: unknown): void {
    if (this.def.valueSetter) this.def.valueSetter(row, value);
    // `T` has no bound here, but rows are always objects
    else if (this.def.field) setPath(row as object, this.def.field, value);
  }

  private optionsCache?: { source: ColumnDef<T>['options']; list: SelectOption[] };
  /** Lists a row-dependent `options` returned, normalised once per list. */
  private rowLists = new WeakMap<object, SelectOption[]>();
  /**
   * Labels of values met in row-dependent options and lookup answers, for places without a
   * row (filter lists, the filter row) and for values the row's list no longer holds.
   */
  private seenLabels = new Map<unknown, string>();

  /**
   * The column's options. With `options` as a function or with `lookup`, the options seen so
   * far: use `optionsFor(row)` where there is a row.
   */
  get options(): SelectOption[] {
    return this.optionsFor();
  }

  /** Whether the options depend on the row (`options` function) or come from a `lookup`. */
  get dynamicOptions(): boolean {
    return typeof this.def.options === 'function' || !!this.def.lookup;
  }

  /** Whether cells show an option's label instead of the raw value. */
  get labelled(): boolean {
    return this.type === 'select' || this.dynamicOptions;
  }

  /**
   * The options a row may pick from: the list, or what the `options` function returns for
   * the row. Without a row (or with a lookup only), the options seen so far.
   */
  optionsFor(row?: T): SelectOption[] {
    const source = this.def.options;
    if (Array.isArray(source)) {
      let cache = this.optionsCache;
      if (!cache || cache.source !== source) {
        cache = this.optionsCache = { source, list: normalizeOptions(source) };
      }
      return cache.list;
    }
    if (typeof source !== 'function' || row === undefined || row === null) {
      return this.seenOptions();
    }
    const raw = source(row);
    if (!raw) return NO_OPTIONS;
    let list = this.rowLists.get(raw);
    if (!list) {
      list = normalizeOptions(raw);
      this.rowLists.set(raw, list);
      this.remember(list);
    }
    return list;
  }

  /**
   * The text of a value: its label among the row's options, else `lookup.label`, else a label
   * seen before, else the value as text.
   */
  labelOf(value: unknown, row?: T): string {
    if (this.def.options) {
      const hit = this.optionsFor(row).find((o) => o.value === value);
      if (hit) return hit.label;
    }
    const named = this.def.lookup?.label?.(value, row);
    if (named !== undefined && named !== null && named !== '') return String(named);
    return this.seenLabels.get(value) ?? String(value);
  }

  /** Keeps the labels of options met at run time (lookup answers, row lists). */
  remember(list: SelectOption[]): void {
    const seen = this.seenLabels;
    for (const o of list) {
      seen.delete(o.value); // newest last, so the oldest go first
      seen.set(o.value, o.label);
    }
    while (seen.size > MAX_SEEN_LABELS) seen.delete(seen.keys().next().value);
  }

  /** The option a typed or pasted text names, by label or by value: the row's, else one seen. */
  optionFromText(text: string, row?: T): SelectOption | undefined {
    const named = (o: SelectOption) => o.label === text || String(o.value) === text;
    const own = this.optionsFor(row).find(named);
    if (own || typeof this.def.options !== 'function' || row == null) return own;
    // not in this row's list: another row's may still name it (the `inOptions` rule then tells)
    return this.seenOptions().find(named);
  }

  private seenOptions(): SelectOption[] {
    if (!this.seenLabels.size) return NO_OPTIONS;
    return [...this.seenLabels].map(([value, label]) => ({ value, label }));
  }

  /** The text of `editor: 'treeselect'` cells (it reads the tree from the column). */
  private treeText?: (value: unknown, params: CellParams<T>) => string;

  /**
   * Text shown in a cell or exported as formatted text. Where there is no cell, such as a
   * group key or a pivot header, `params` holds what there is (`{ value }`).
   */
  format(value: unknown, params?: Partial<CellParams<T>>, locale?: string): string {
    // formatters and the tree's text take what there is, as before: they read `row` and the
    // rest only when the value comes from a cell
    const cell = params as CellParams<T>;
    if (this.def.formatter) return this.def.formatter(value, cell);
    // the editors whose values are not text: their names, the label in the tree
    if (this.def.editor === 'treeselect' && params)
      return (this.treeText ??= treeFormatter<T>())(value, cell);
    if (this.def.editor === 'file') return fileText(value);
    // a group row is not a row of the data: row-dependent options cannot take it
    return defaultFormat(this, value, locale, params?.node?.group ? undefined : params?.row);
  }

  /** Text typed or pasted into the column, turned into a value; `row` for its own options. */
  parse(text: string, row?: T): unknown {
    if (this.isFormulaText(text.trim())) return text.trim();
    if (this.def.parser) return this.def.parser(text);
    if (this.labelled) {
      const opt = this.optionFromText(text, row);
      if (opt) return opt.value;
      if (this.type === 'select') return text;
    }
    switch (this.type) {
      case 'number':
        return toNumber(text);
      case 'boolean': {
        const s = text.trim().toLowerCase();
        return s === 'true' || s === '1' || s === 'y' || s === 'yes' || s === 'x';
      }
      default:
        return text;
    }
  }
}

/** Labels kept from lookups and row lists, per column; the oldest go first. */
const MAX_SEEN_LABELS = 10000;
const NO_OPTIONS: SelectOption[] = [];

/** Options as `{ value, label }`: plain values are their own label. */
export function normalizeOptions(
  list: ReadonlyArray<SelectOption | string | number>,
): SelectOption[] {
  return list.map((o) => (typeof o === 'object' ? o : { value: o, label: String(o) }));
}

const numberFormats = new Map<string, Intl.NumberFormat>();
const dateFormats = new Map<string, Intl.DateTimeFormat>();

/** Text of a value as the column shows it; `row` picks row-dependent option labels. */
export function defaultFormat<T>(col: Column<T>, value: unknown, locale?: string, row?: T): string {
  if (value === null || value === undefined) return '';
  // rich text shows its runs in the cell; as text it is the runs' texts
  if (isRichText(value)) value = richTextString(value);
  if (Array.isArray(value) && col.def.editor === 'daterange') {
    const [from, to] = value.map((v) => (v == null ? '' : defaultFormat(col, v, locale, row)));
    return from || to ? `${from} – ${to ?? ''}`.trim() : '';
  }
  if (Array.isArray(value)) return value.map((v) => defaultFormat(col, v, locale, row)).join(', ');
  if (col.labelled) return col.labelOf(value, row);
  // a time of day, whatever the column's type: the day of a Date is not shown
  if (col.def.editor === 'time') {
    const t = timeOfValue(value);
    if (t === null) return String(value);
    const fm = col.formatters(locale);
    const hit = fm.dates.get(t);
    if (hit !== undefined) return hit;
    const text = fm.date.format(secondsToDate(t));
    fm.dates.set(t, text);
    return text;
  }
  switch (col.type) {
    case 'number': {
      const n = typeof value === 'number' && value === value ? value : toNumber(value);
      if (n === null) return String(value);
      // Intl formatting costs more than a lookup; quantities and prices repeat
      const fm = col.formatters(locale);
      if (n === 0) return fm.number.format(n); // the map would merge 0 and -0
      const hit = fm.numbers.get(n);
      if (hit !== undefined) return hit;
      const text = fm.number.format(n);
      if (fm.numbers.size > 50_000) fm.numbers.clear();
      fm.numbers.set(n, text);
      return text;
    }
    case 'date': {
      // dates repeat a lot (exports of a million rows): format each distinct one once
      const memo = col.formatters(locale).dates;
      const key =
        typeof value === 'string' ? value : value instanceof Date ? value.getTime() : null;
      if (key !== null) {
        const hit = memo.get(key);
        if (hit !== undefined) return hit;
      }
      const d = toDate(value);
      if (!d) return String(value);
      const text = col.formatters(locale).date.format(d);
      if (key !== null) {
        if (memo.size > 50_000) memo.clear();
        memo.set(key, text);
      }
      return text;
    }
    case 'boolean':
      return value ? 'true' : 'false';
    default:
      return String(value);
  }
}

export interface PaneColumns<T> {
  left: Column<T>[];
  center: Column<T>[];
  right: Column<T>[];
}

function splitPanes<T>(cols: Column<T>[]): PaneColumns<T> {
  return {
    left: cols.filter((c) => c.pinned === 'left'),
    center: cols.filter((c) => !c.pinned),
    right: cols.filter((c) => c.pinned === 'right'),
  };
}

/**
 * Holds the leaf columns in user order, and resolves pinning, visibility and widths.
 * Display order is left pinned, then center, then right pinned.
 */
export class ColumnModel<T = RowData> {
  /** All leaf columns, in user order (hidden included). */
  all: Column<T>[] = [];
  /** Columns on screen, in display order. */
  displayed: Column<T>[] = [];
  /**
   * Columns the user has visible, in display order: `displayed` before `responsive` hid the
   * ones that do not fit. Exports and the quick filter use these.
   */
  shown: Column<T>[] = [];
  /**
   * List view (`listView`): rows show as cards in one column, with the checkbox column if any,
   * instead of the columns.
   */
  listMode = false;
  panes: PaneColumns<T> = { left: [], center: [], right: [] };
  widths = { left: 0, center: 0, right: 0 };
  /** Number of header rows taken by header groups and leaves. */
  headerDepth = 1;
  /** Parses and works out column formulas; `registerFunction` adds to its functions. */
  readonly formulas = new FormulaHost();
  /** Formula names: column ids, fields and headers (lower case for headers). */
  private names = new Map<string, Column<T>>();
  /** Cells being worked out right now (column → rows), to catch formulas that use themselves. */
  private evaluating = new Map<Column<T>, Set<unknown>>();
  /**
   * Where cell addresses (`B3`, `A1:C4`) read from: the rows in source order. Set by the
   * grid; without it addresses give `#REF!`.
   */
  sheet?: SheetSource<T>;
  /** Data columns in the order of the column definitions: column A, B, C… */
  sheetColumns: Column<T>[] = [];
  private sheetCache: { version: number; rows: T[]; index: Map<T, number> } | null = null;
  /** Results of formulas while the data is unchanged, once formulas read cells by address. */
  private results = new Map<Column<T>, WeakMap<object, { f: string; v: unknown }>>();
  private resultsVersion = -1;
  /** The workbook this sheet belongs to, for `Sheet2!A1` references. Set by the workbook. */
  links?: SheetLinks;
  /**
   * Cells that show part of a formula's range result (spilling), by column and row, kept
   * while the data is unchanged. `spilling` says whether any exists.
   */
  private spills = new Map<Column<T>, Map<unknown, { value: unknown; anchor: string }>>();
  spilling = false;
  /** The size of each spilled result, by the `colId:rowIndex` of its formula. */
  private spillSizes = new Map<string, { rows: number; cols: number }>();

  /**
   * Whether an empty cell may show a spilled value: some formula spilled, or formulas read
   * the sheet and have not been worked out since the data changed.
   */
  get mayHaveSpills(): boolean {
    if (!this.formulas.usesCells || !this.sheet) return false;
    return this.spilling || this.resultsVersion !== this.dataVersion();
  }
  /** Set while the spills are being worked out again because a pass found new ones. */
  private spillsChanged = false;

  /** A number that changes with this sheet's data and that of every linked sheet. */
  private dataVersion(): number {
    return (this.sheet?.version() ?? 0) + (this.links?.version() ?? 0);
  }

  /** Forgets results and spills when the data changed, and works the sheet out again. */
  private sync(): void {
    const version = this.dataVersion();
    if (version === this.resultsVersion) return;
    this.results = new Map();
    this.spills = new Map();
    this.spillSizes = new Map();
    this.spilling = false;
    this.resultsVersion = version;
    this.warm();
  }

  /** The value a formula spilled into an empty cell, or undefined. */
  spilledValue(col: Column<T>, row: T): unknown {
    if (this.formulas.usesCells && this.sheet) this.sync();
    return this.spills.get(col)?.get(row)?.value;
  }

  /**
   * The rows and columns a formula cell's result spilled over (its own cell included), or
   * undefined when it did not spill.
   */
  spillExtent(col: Column<T>, row: T): { rows: number; cols: number } | undefined {
    if (this.formulas.usesCells && this.sheet) this.sync();
    const r = this.sheetRows().index.get(row);
    return r === undefined ? undefined : this.spillSizes.get(`${col.colId}:${r}`);
  }

  /** Where the spilled value of a cell comes from (`colId:rowIndex` of its formula), if any. */
  spillSource(col: Column<T>, row: T): string | undefined {
    return this.spills.get(col)?.get(row)?.anchor;
  }

  /**
   * A formula gave a range at a cell: claims the cells below and to the right for its values,
   * as Excel's dynamic arrays do. Returns the value the formula's own cell shows: the first
   * one, or `#SPILL!` when a cell in the way holds a value, lies past the data or is claimed.
   */
  private spill(col: Column<T>, row: T, values: unknown[][]): unknown {
    const { rows, index } = this.sheetRows();
    const r0 = index.get(row);
    const c0 = this.sheetColumns.indexOf(col);
    if (r0 === undefined || c0 < 0) return values[0][0];
    const anchor = `${col.colId}:${r0}`;
    this.spillSizes.delete(anchor);
    const targets: Array<[Column<T>, T, unknown]> = [];
    for (let dr = 0; dr < values.length; dr++) {
      for (let dc = 0; dc < values[dr].length; dc++) {
        if (!dr && !dc) continue;
        const c = this.sheetColumns[c0 + dc];
        const r = rows[r0 + dr];
        if (!c || r === undefined || c.computed) return '#SPILL!';
        if (!isBlank(c.getRaw(r))) return '#SPILL!';
        const claimed = this.spills.get(c)?.get(r);
        if (claimed && claimed.anchor !== anchor) return '#SPILL!';
        targets.push([c, r, values[dr][dc]]);
      }
    }
    for (const [c, r, value] of targets) {
      let map = this.spills.get(c);
      if (!map) this.spills.set(c, (map = new Map()));
      const had = map.get(r);
      if (!had || had.value !== value) this.spillsChanged = true;
      map.set(r, { value, anchor });
    }
    if (targets.length) {
      this.spilling = true;
      this.spillSizes.set(anchor, { rows: values.length, cols: values[0].length });
    }
    return values[0][0];
  }

  /** Rows of the sheet in source order (row 1 is the first), cached per data version. */
  sheetRows(): { rows: T[]; index: Map<T, number> } {
    const src = this.sheet;
    if (!src) return { rows: [], index: new Map() };
    const version = src.version();
    if (!this.sheetCache || this.sheetCache.version !== version) {
      const rows = src.rows();
      this.sheetCache = { version, rows, index: new Map(rows.map((r, i) => [r, i])) };
    }
    return this.sheetCache;
  }

  /**
   * Whether a name in a formula is a column or a field: then it is read as one even when it
   * looks like an address (`ab1`), and rewriting references leaves it alone.
   */
  readonly isFieldName = (name: string): boolean =>
    !!this.get(name) || this.sheetColumns.some((c) => c.field === name);

  /** Where a cell lies on the sheet, 0-based; null for a row or column that is not on it. */
  sheetPlace(col: Column<T>, row: T): { row: number; col: number } | null {
    const c = this.sheetColumns.indexOf(col);
    const r = this.sheetRows().index.get(row);
    return c < 0 || r === undefined ? null : { row: r, col: c };
  }

  /**
   * A typed formula (with its `=`) copied from one sheet cell to another: the relative parts
   * of its references move by the distance between them (`shiftReferences`). Unchanged when
   * either cell is not on the sheet.
   */
  moveFormula(
    formula: string,
    from: { row: number; col: number } | null,
    to: { row: number; col: number } | null,
  ): string {
    if (!from || !to) return formula;
    const moved = formulaRuntime().shiftReferences(
      formula.slice(1),
      to.row - from.row,
      to.col - from.col,
      this.isFieldName,
    );
    return `=${moved}`;
  }

  /** Forgets cached formula results (after new functions, columns or outside data changes). */
  clearFormulaResults(): void {
    this.results = new Map();
    this.sheetCache = null;
    // spills are worked out again on the next read
    this.resultsVersion = -1;
  }

  /** Works out `formula` for `col` on `row`. Errors come back as their code (`#DIV/0!`). */
  evaluate(col: Column<T>, formula: string, row: T): unknown {
    let rows = this.evaluating.get(col);
    if (rows?.has(row)) throw new FormulaError('#CYCLE!');
    // once formulas read cells, a value may be read many times: keep it while data is unchanged
    const cached =
      this.formulas.usesCells && this.sheet && col.model === this && typeof row === 'object' && row;
    if (cached) {
      this.sync();
      const hit = this.results.get(col)?.get(row as object);
      if (hit && hit.f === formula) return hit.v;
    }
    if (!rows) this.evaluating.set(col, (rows = new Set()));
    rows.add(row);
    // one scope object for every row (no closure per cell); saved and restored around
    // nested formulas, which work out another column of the same row
    const prevCol = this.scopeCol;
    const prevRow = this.scopeRow;
    this.scopeCol = col;
    this.scopeRow = row;
    try {
      let v = this.formulas.evaluate(formula, this.scope, !!cached);
      if (Array.isArray(v)) v = this.spill(col, row, v);
      if (cached) {
        let map = this.results.get(col);
        if (!map) this.results.set(col, (map = new WeakMap()));
        map.set(row as object, { f: formula, v });
      }
      return v;
    } finally {
      this.scopeCol = prevCol;
      this.scopeRow = prevRow;
      rows.delete(row);
      if (!rows.size) this.evaluating.delete(col);
    }
  }

  private warming = false;

  /**
   * Works out every formula cell from the top row down, once per data version. A running
   * total (`=D1+B2` in each row) then reads the cached cell above instead of recursing
   * through thousands of rows, which would overflow the stack.
   */
  private warm(): void {
    if (this.warming) return;
    const cols = this.sheetColumns.filter((c) => c.def.formula !== undefined || c.def.formulas);
    if (!cols.length) return;
    this.warming = true;
    try {
      // a formula that read a cell before a range result spilled into it read it empty: once
      // a pass finds new spills, the results are worked out again (a few times at most)
      for (let pass = 0; pass < 4; pass++) {
        this.spillsChanged = false;
        for (const row of this.sheetRows().rows) {
          for (const c of cols) {
            try {
              c.getValue(row);
            } catch {
              // a cell being worked out right now: its own evaluation gives the answer
            }
          }
        }
        if (!this.spillsChanged) break;
        this.results = new Map();
      }
    } finally {
      this.warming = false;
    }
  }

  /** The value of a sheet cell, an error code thrown. */
  private cellValue(col: Column<T> | undefined, row: T | undefined): unknown {
    if (!col) throw new FormulaError('#REF!');
    if (row === undefined) return null; // past the last row: an empty cell
    // formulas read a rich text cell as its text
    return plainValue(col.getValue(row));
  }

  private scopeCol: Column<T> | null = null;
  private scopeRow: T | null = null;
  private readonly scope: FormulaScope = {
    get: (name: string, bracket: boolean): unknown => {
      const col = this.scopeCol;
      const row = this.scopeRow as T;
      const other = bracket
        ? (this.names.get(name) ?? this.names.get(`h:${name.toLowerCase()}`))
        : this.names.get(name);
      let v: unknown;
      if (other === col) throw new FormulaError('#CYCLE!');
      if (other) v = plainValue(other.getValue(row));
      else if (bracket) throw new FormulaError('#NAME?');
      else v = plainValue(getPath(row, name));
      if (isErrorCode(v)) throw new FormulaError(v);
      return v;
    },
    // a column or a field of the row wins over a cell address of the same spelling (`ab1`)
    has: (name: string): boolean =>
      !this.sheet || this.names.has(name) || getPath(this.scopeRow, name) !== undefined,
    defines: (name: string): boolean =>
      this.names.has(name) || getPath(this.scopeRow, name) !== undefined,
    cell: (c: number, r: number, sheet?: string): unknown =>
      sheet === undefined ? this.sheetCell(c, r) : this.linked(sheet).sheetCell(c, r),
    range: (from: CellAddress, to: CellAddress, sheet?: string): unknown[][] =>
      sheet === undefined ? this.sheetRange(from, to) : this.linked(sheet).sheetRange(from, to),
    here: () => {
      const col = this.scopeCol;
      const r = this.scopeRow === null ? -1 : (this.sheetRows().index.get(this.scopeRow) ?? -1);
      const c = col ? this.sheetColumns.indexOf(col) : -1;
      return r < 0 || c < 0 ? null : { row: r, col: c };
    },
  };

  /**
   * The column a name in a formula reads: an id or field, or a header in `[brackets]`, as
   * formulas look them up. Undefined for a field of the row that is no column.
   */
  columnOf(name: string, bracket: boolean): Column<T> | undefined {
    return bracket
      ? (this.names.get(name) ?? this.names.get(`h:${name.toLowerCase()}`))
      : this.names.get(name);
  }

  /** Another sheet of the workbook by name; `#REF!` when there is none. */
  private linked(name: string): ColumnModel<RowData> {
    const other = this.links?.resolve(name);
    if (!other || !other.sheet) throw new FormulaError('#REF!');
    return other;
  }

  /** The value of the sheet cell at a 0-based column and row, an error code thrown. */
  sheetCell(c: number, r: number): unknown {
    const v = this.cellValue(this.sheetColumns[c], this.sheetRows().rows[r]);
    if (isErrorCode(v)) throw new FormulaError(v);
    return v;
  }

  /** Values of a range of this sheet, rows of cells; `row: -1` means whole columns. */
  sheetRange(from: CellAddress, to: CellAddress): unknown[][] {
    {
      const { rows } = this.sheetRows();
      const c0 = Math.min(from.col, to.col);
      const c1 = Math.max(from.col, to.col);
      if (c0 >= this.sheetColumns.length) throw new FormulaError('#REF!');
      const whole = from.row < 0;
      const r0 = whole ? 0 : Math.min(from.row, to.row);
      // a range past the data stops at the last row: the cells below are empty
      const r1 = Math.min(rows.length - 1, whole ? rows.length - 1 : Math.max(from.row, to.row));
      const out: unknown[][] = [];
      for (let r = r0; r <= r1; r++) {
        const line: unknown[] = [];
        for (let c = c0; c <= c1; c++) {
          const col = this.sheetColumns[c];
          let v: unknown = null;

          if (col) {
            v = plainValue(col.getValue(rows[r]));
            // an error stays in the range: the function using it decides (IFERROR, COUNTIF…)
            if (isErrorCode(v)) v = new FormulaError(v);
          }
          line.push(v);
        }
        out.push(line);
      }
      if (!out.length) out.push(new Array(c1 - c0 + 1).fill(null));
      return out;
    }
  }

  setColumns(
    defs: ColumnDef<T>[],
    defaults: Partial<ColumnDef<T>> = {},
    specials: SpecialColumn[] = [],
    presets: Map<string, Partial<ColumnDef<T>>> = new Map(),
  ): void {
    const previous = new Map(this.all.map((c) => [c.colId, c]));
    const used = new Set<string>();
    const out: Column<T>[] = [];

    const specialDefs: Record<SpecialColumn, ColumnDef<T>> = {
      check: {
        header: '',
        width: 36,
        pinned: 'left',
        resizable: false,
        sortable: false,
        movable: false,
        filter: false,
        align: 'center',
      },
      rownum: {
        header: '#',
        width: 50,
        pinned: 'left',
        resizable: true,
        sortable: false,
        movable: false,
        filter: false,
        align: 'right',
      },
      status: {
        header: '',
        width: 34,
        pinned: 'left',
        resizable: false,
        sortable: false,
        movable: false,
        filter: false,
        align: 'center',
      },
      expand: {
        header: '',
        width: 32,
        pinned: 'left',
        resizable: false,
        sortable: false,
        movable: false,
        filter: false,
        align: 'center',
      },
      list: {
        header: '',
        width: 300,
        flex: 1,
        resizable: false,
        sortable: false,
        movable: false,
        filter: false,
      },
      actions: {
        header: '',
        width: 116,
        pinned: 'right',
        resizable: true,
        sortable: false,
        movable: false,
        filter: false,
        align: 'center',
      },
    };
    for (const s of specials) {
      if (s === 'actions') continue; // last, after the data columns
      const col = new Column<T>(specialDefs[s], `__${s}`, [], s);
      // the + column shows only once a column is hidden for lack of room
      if (s === 'expand') col.autoHidden = true;
      out.push(col);
      used.add(`__${s}`);
    }

    const groupIds = new Map<ColumnDef<T>, string>();
    const usedGroupIds = new Set<string>();
    const walk = (list: ColumnDef<T>[], groups: ColumnDef<T>[]) => {
      for (const raw of list) {
        if (raw.children?.length) {
          const base = raw.groupId ?? raw.header ?? 'group';
          let gid = base;
          for (let n = 1; usedGroupIds.has(gid); n++) gid = `${base}_${n}`;
          usedGroupIds.add(gid);
          groupIds.set(raw, gid);
          walk(raw.children, [...groups, raw]);
          continue;
        }
        const preset = raw.preset ? presets.get(raw.preset) : undefined;
        const def: ColumnDef<T> = { ...defaults, ...preset, ...raw };
        let id = def.colId ?? def.field ?? def.header ?? 'col';
        let n = 1;
        while (used.has(id)) id = `${def.colId ?? def.field ?? def.header ?? 'col'}_${n++}`;
        used.add(id);
        const col = new Column<T>(def, id, groups);
        // keep user-made changes (width, pin, visibility) when columns are re-set with the same ids
        const prev = previous.get(id);
        if (prev && raw.width === undefined) {
          col.width = prev.width;
          col.baseWidth = prev.baseWidth;
          col.flexLocked = prev.flexLocked;
        }
        out.push(col);
      }
    };
    walk(defs, []);
    if (specials.includes('actions'))
      out.push(new Column<T>(specialDefs.actions, '__actions', [], 'actions'));
    this.all = out;
    this.names = new Map();
    for (const c of out) {
      if (c.special) continue;
      c.model = this;
      if (c.def.header) this.names.set(`h:${c.def.header.toLowerCase()}`, c);
    }
    for (const c of out)
      if (!c.special && c.field && !this.names.has(c.field)) this.names.set(c.field, c);
    for (const c of out) if (!c.special) this.names.set(c.colId, c);
    this.sheetColumns = out.filter((c) => !c.special);
    this.clearFormulaResults();
    this.headerDepth = Math.max(1, ...out.map((c) => c.groups.length + 1));
    this.groupIds = groupIds;
    this.collapsible = new Set();
    for (const c of out) {
      // a group is collapsible when a column or group right under it says when it shows
      const chain = [...c.groups.slice(1), c.def];
      chain.forEach((d, k) => {
        if (d.columnGroupShow) this.collapsible.add(c.groups[k]);
      });
    }
    for (const grp of this.collapsible) {
      const id = groupIds.get(grp)!;
      if (!this.groupOpen.has(id)) this.groupOpen.set(id, !!grp.openByDefault);
    }
    this.refresh();
  }

  // ------------------------------------------------------------ collapsible header groups

  /** Ids of the header groups (`groupId`, else the header, made unique). */
  private groupIds = new Map<ColumnDef<T>, string>();
  /** Header groups with a child that has `columnGroupShow`. */
  private collapsible = new Set<ColumnDef<T>>();
  /** Open state of collapsible groups by id; kept when the columns are set again. */
  private groupOpen = new Map<string, boolean>();

  /** The id of a header group. */
  groupIdOf(group: ColumnDef<T>): string | undefined {
    return this.groupIds.get(group);
  }

  isCollapsible(group: ColumnDef<T>): boolean {
    return this.collapsible.has(group);
  }

  /** Whether a collapsible header group is open; undefined for an unknown or plain group. */
  isGroupOpen(groupId: string): boolean | undefined {
    for (const grp of this.collapsible)
      if (this.groupIds.get(grp) === groupId) return this.groupOpen.get(groupId) ?? false;
    return undefined;
  }

  /** Opens or closes a collapsible group. Returns false when nothing changed. */
  setGroupOpen(groupId: string, open: boolean): boolean {
    if (this.isGroupOpen(groupId) === undefined || this.isGroupOpen(groupId) === open) return false;
    this.groupOpen.set(groupId, open);
    this.refresh();
    return true;
  }

  /** Open state of every collapsible group, by id. */
  openGroups(): Record<string, boolean> {
    const out: Record<string, boolean> = {};
    for (const grp of this.collapsible) {
      const id = this.groupIds.get(grp)!;
      out[id] = this.groupOpen.get(id) ?? false;
    }
    return out;
  }

  get hasCollapsibleGroups(): boolean {
    return this.collapsible.size > 0;
  }

  /** True when a closed (or open) group above the column hides it. */
  private collapsedByGroup(c: Column<T>): boolean {
    if (!this.collapsible.size) return false;
    const chain = [...c.groups.slice(1), c.def];
    return chain.some((d, k) => {
      const show = d.columnGroupShow;
      if (!show || !this.collapsible.has(c.groups[k])) return false;
      const open = this.groupOpen.get(this.groupIds.get(c.groups[k])!) ?? false;
      return show === 'open' ? !open : open;
    });
  }

  refresh(): void {
    for (const c of this.all) c.groupCollapsed = this.collapsedByGroup(c);
    const vis = this.all.filter((c) => !c.hidden && !c.groupCollapsed);
    const shown = splitPanes(vis.filter((c) => c.special !== 'expand' && c.special !== 'list'));
    this.shown = [...shown.left, ...shown.center, ...shown.right];
    this.panes = splitPanes(
      this.listMode
        ? vis.filter((c) => c.special === 'check' || c.special === 'list')
        : vis.filter((c) => !c.autoHidden && c.special !== 'list'),
    );
    this.displayed = [...this.panes.left, ...this.panes.center, ...this.panes.right];
    this.layout();
  }

  /**
   * Grows `flex` columns to fill `available` pixels, then sets x offsets. Without flex columns
   * and with `fit`, the scrolling data columns grow instead, in proportion to their widths.
   */
  applyFlex(available: number, fit = false): boolean {
    const isFlex = (c: Column<T>) => !!c.def.flex && !c.flexLocked;
    const flexCols = this.displayed.filter(isFlex);
    if (available <= 0) return false;
    if (!flexCols.length) return fit ? this.fit(available) : false;
    const fixed = this.displayed.filter((c) => !isFlex(c)).reduce((s, c) => s + c.width, 0);
    const totalFlex = flexCols.reduce((s, c) => s + (c.def.flex ?? 0), 0);
    const remaining = Math.max(0, available - fixed);
    const before = flexCols.map((c) => c.width);
    // each share ends where the sum of the exact ones does, in whole pixels: rounded down one by
    // one, they left a gap of up to a pixel for each column at the end of the grid
    let flex = 0;
    let given = 0;
    for (const c of flexCols) {
      flex += c.def.flex ?? 0;
      const end = Math.floor((remaining * flex) / totalFlex);
      c.width = Math.max(c.minWidth, Math.min(c.maxWidth, end - given));
      given = end;
    }
    const changed = flexCols.some((c, i) => c.width !== before[i]);
    this.layout();
    return changed;
  }

  /** Grows the free scrolling data columns so all columns fill `available`; never shrinks them. */
  private fit(available: number): boolean {
    const free = this.panes.center.filter((c) => c.isData && !c.flexLocked && !c.def.flex);
    if (!free.length) return false;
    const before = free.map((c) => c.width);
    for (const c of free) c.width = Math.max(c.minWidth, Math.min(c.maxWidth, c.baseWidth));
    let extra = available - this.displayed.reduce((s, c) => s + c.width, 0);
    // a few passes: a column held back by maxWidth passes its share to the others
    let open = free.filter((c) => c.width < c.maxWidth);
    while (extra >= 1 && open.length) {
      const weight = open.reduce((s, c) => s + c.width, 0);
      let given = 0;
      open.forEach((c, i) => {
        const share =
          i === open.length - 1 ? extra - given : Math.floor((extra * c.width) / weight);
        const w = Math.min(c.maxWidth, c.width + share);
        given += w - c.width;
        c.width = w;
      });
      extra -= given;
      if (given === 0) break;
      open = open.filter((c) => c.width < c.maxWidth);
    }
    this.layout();
    return free.some((c, i) => c.width !== before[i]);
  }

  layout(): void {
    for (const side of ['left', 'center', 'right'] as const) {
      let x = 0;
      for (const c of this.panes[side]) {
        c.left = x;
        x += c.width;
      }
      this.widths[side] = x;
    }
  }

  get(colId: string): Column<T> | undefined {
    return this.all.find((c) => c.colId === colId);
  }

  /** Texts and locale of date interval columns (`find('orderDate:month')`). Set by the grid. */
  intervalContext: () => IntervalContext = () => DEFAULT_INTERVAL_CONTEXT;
  private intervals = new Map<string, { base: Column<T>; col: Column<T> }>();

  /**
   * A column named by a group or pivot field: a column id, a field, or either with a date
   * interval (`'orderDate:month'`), which gives a column of its own made for the purpose.
   */
  find(name: string): Column<T> | undefined {
    const col = this.get(name) ?? this.all.find((c) => c.isData && c.field === name);
    if (col) return col;
    const parsed = parseIntervalName(name);
    if (!parsed) return undefined;
    const base = this.get(parsed.base) ?? this.all.find((c) => c.isData && c.field === parsed.base);
    if (!base) return undefined;
    const known = this.intervals.get(name);
    // the same column object while its base stays, so group caches keep their columns
    if (
      known?.base === base &&
      known.col.header === this.intervalContext().header(base.header, parsed.interval)
    )
      return known.col;
    const made = intervalColumn(base, name, parsed.interval, () => this.intervalContext());
    this.intervals.set(name, { base, col: made });
    return made;
  }

  paneOf(col: Column<T>): 'left' | 'center' | 'right' {
    return col.pinned === 'left' ? 'left' : col.pinned === 'right' ? 'right' : 'center';
  }

  /** Index in `displayed` of the first center column. */
  get centerStart(): number {
    return this.panes.left.length;
  }

  /** Moves a column before the column at `toIndex` in display order. */
  move(colId: string, toDisplayIndex: number): void {
    const col = this.get(colId);
    if (!col) return;
    const target = this.displayed[toDisplayIndex];
    this.all.splice(this.all.indexOf(col), 1);
    if (!target || target === col) {
      // past the end of its pane: after the last displayed column of that pane
      const pane = this.panes[this.paneOf(col)].filter((c) => c !== col);
      const last = pane[pane.length - 1];
      this.all.splice(last ? this.all.indexOf(last) + 1 : this.all.length, 0, col);
    } else {
      this.all.splice(this.all.indexOf(target), 0, col);
    }
    this.refresh();
  }

  /** Columns whose span intersects [x0, x1) in center pane coordinates. */
  centerRange(x0: number, x1: number): [number, number] {
    const cols = this.panes.center;
    if (!cols.length) return [0, 0];
    let lo = 0;
    let hi = cols.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cols[mid].left + cols[mid].width <= x0) lo = mid + 1;
      else hi = mid;
    }
    let end = lo;
    while (end < cols.length && cols[end].left < x1) end++;
    return [lo, Math.max(end, lo + 1)];
  }
}
