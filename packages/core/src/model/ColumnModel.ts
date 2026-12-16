/* eslint-disable @typescript-eslint/no-explicit-any */
import type { CellParams, ColumnDef, ColumnType, PinSide, RowData, SelectOption } from '../types';
import { getPath, setPath, toDate, toNumber } from '../utils/value';
import { FormulaEngine, FormulaError, isErrorCode } from '../formula/formula';

export type SpecialColumn = 'rownum' | 'status' | 'check' | 'actions';

/** A leaf column, resolved from a ColumnDef. */
export class Column<T = RowData> {
  readonly colId: string;
  readonly def: ColumnDef<T>;
  /** Header groups this column sits under, outermost first. */
  readonly groups: ColumnDef<T>[];
  width: number;
  pinned: PinSide | undefined;
  hidden: boolean;
  readonly special?: SpecialColumn;
  /** Set by the layout: x offset inside its pane. */
  left = 0;
  /** Set once the user resized a `flex` column: it keeps its width from then on. */
  flexLocked = false;
  /** The model this column belongs to: formulas look up other columns there. */
  model?: ColumnModel<T>;

  constructor(def: ColumnDef<T>, colId: string, groups: ColumnDef<T>[], special?: SpecialColumn) {
    this.def = def;
    this.colId = colId;
    this.groups = groups;
    this.special = special;
    this.width = def.width ?? 120;
    this.pinned = def.pinned;
    this.hidden = !!def.hidden;
  }

  get field(): string | undefined {
    return this.def.field;
  }
  get header(): string {
    return this.def.header ?? this.def.field ?? '';
  }
  get type(): ColumnType {
    return this.def.type ?? 'text';
  }
  get minWidth(): number {
    return this.def.minWidth ?? 40;
  }
  get maxWidth(): number {
    return this.def.maxWidth ?? 2000;
  }
  get isData(): boolean {
    return !this.special;
  }

  /** The value a row shows: a parent's total (tree `aggregateParents`) or `getValue`. */
  valueOf(node: { data: T; aggregates?: Record<string, any> }): any {
    const agg = node.aggregates;
    return agg && this.colId in agg ? agg[this.colId] : this.getValue(node.data);
  }

  getValue(row: T): any {
    if (this.def.formula !== undefined) return this.evaluate(this.def.formula, row);
    const raw = this.getRaw(row);
    return this.isFormulaText(raw) ? this.evaluate(raw.slice(1), row) : raw;
  }

  /** The stored value, before any typed formula is worked out. */
  getRaw(row: T): any {
    if (this.def.valueGetter) return this.def.valueGetter(row);
    return this.def.field ? getPath(row, this.def.field) : undefined;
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
  evaluate(formula: string, row: T): any {
    const model = this.model;
    if (!model) return '#NAME?';
    return model.evaluate(this, formula, row);
  }

  setValue(row: T, value: any): void {
    if (this.def.valueSetter) this.def.valueSetter(row, value);
    else if (this.def.field) setPath(row, this.def.field, value);
  }

  private optionsCache?: { source: ColumnDef<T>['options']; list: SelectOption[] };

  get options(): SelectOption[] {
    const source = this.def.options;
    let cache = this.optionsCache;
    if (!cache || cache.source !== source) {
      const list = (source ?? []).map((o) =>
        typeof o === 'object' ? o : { value: o, label: String(o) },
      );
      cache = this.optionsCache = { source, list };
    }
    return cache.list;
  }

  /** Text shown in a cell or exported as formatted text. */
  format(value: any, params: CellParams<T>, locale?: string): string {
    if (this.def.formatter) return this.def.formatter(value, params);
    return defaultFormat(this, value, locale);
  }

  /** Text typed or pasted into the column, turned into a value. */
  parse(text: string): any {
    if (this.isFormulaText(text.trim())) return text.trim();
    if (this.def.parser) return this.def.parser(text);
    switch (this.type) {
      case 'number':
        return toNumber(text);
      case 'boolean': {
        const s = text.trim().toLowerCase();
        return s === 'true' || s === '1' || s === 'y' || s === 'yes' || s === 'x';
      }
      case 'select': {
        const opt = this.options.find((o) => o.label === text || String(o.value) === text);
        return opt ? opt.value : text;
      }
      default:
        return text;
    }
  }
}

const numberFormats = new Map<string, Intl.NumberFormat>();
const dateFormats = new Map<string, Intl.DateTimeFormat>();

export function defaultFormat(col: Column<any>, value: any, locale?: string): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.map((v) => defaultFormat(col, v, locale)).join(', ');
  switch (col.type) {
    case 'number': {
      const n = toNumber(value);
      if (n === null) return String(value);
      const key = `${locale}|${JSON.stringify(col.def.numberFormat ?? {})}`;
      let f = numberFormats.get(key);
      if (!f) numberFormats.set(key, (f = new Intl.NumberFormat(locale, col.def.numberFormat)));
      return f.format(n);
    }
    case 'date': {
      const d = toDate(value);
      if (!d) return String(value);
      const key = `${locale}|${JSON.stringify(col.def.dateFormat ?? {})}`;
      let f = dateFormats.get(key);
      if (!f) dateFormats.set(key, (f = new Intl.DateTimeFormat(locale, col.def.dateFormat)));
      return f.format(d);
    }
    case 'boolean':
      return value ? 'true' : 'false';
    case 'select': {
      const opt = col.options.find((o) => o.value === value);
      return opt ? opt.label : String(value);
    }
    default:
      return String(value);
  }
}

export interface PaneColumns<T> {
  left: Column<T>[];
  center: Column<T>[];
  right: Column<T>[];
}

/**
 * Holds the leaf columns in user order, and resolves pinning, visibility and widths.
 * Display order is left pinned, then center, then right pinned.
 */
export class ColumnModel<T = RowData> {
  /** All leaf columns, in user order (hidden included). */
  all: Column<T>[] = [];
  /** Visible columns in display order. */
  displayed: Column<T>[] = [];
  panes: PaneColumns<T> = { left: [], center: [], right: [] };
  widths = { left: 0, center: 0, right: 0 };
  /** Number of header rows taken by header groups and leaves. */
  headerDepth = 1;
  /** Parses and works out column formulas; `registerFunction` adds to its functions. */
  readonly formulas = new FormulaEngine();
  /** Formula names: column ids, fields and headers (lower case for headers). */
  private names = new Map<string, Column<T>>();
  /** Columns being worked out right now, to catch formulas that use themselves. */
  private evaluating = new Set<Column<T>>();

  /** Works out `formula` for `col` on `row`. Errors come back as their code (`#DIV/0!`). */
  evaluate(col: Column<T>, formula: string, row: T): any {
    if (this.evaluating.has(col)) throw new FormulaError('#CYCLE!');
    this.evaluating.add(col);
    // one scope object for every row (no closure per cell); saved and restored around
    // nested formulas, which work out another column of the same row
    const prevCol = this.scopeCol;
    const prevRow = this.scopeRow;
    this.scopeCol = col;
    this.scopeRow = row;
    try {
      return this.formulas.evaluate(formula, this.scope);
    } finally {
      this.scopeCol = prevCol;
      this.scopeRow = prevRow;
      this.evaluating.delete(col);
    }
  }

  private scopeCol: Column<T> | null = null;
  private scopeRow: T | null = null;
  private readonly scope = {
    get: (name: string, bracket: boolean): any => {
      const col = this.scopeCol;
      const row = this.scopeRow as T;
      const other = bracket
        ? (this.names.get(name) ?? this.names.get(`h:${name.toLowerCase()}`))
        : this.names.get(name);
      let v: any;
      if (other === col) throw new FormulaError('#CYCLE!');
      if (other) v = other.getValue(row);
      else if (bracket) throw new FormulaError('#NAME?');
      else v = getPath(row, name);
      if (isErrorCode(v)) throw new FormulaError(v);
      return v;
    },
  };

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
      out.push(new Column<T>(specialDefs[s], `__${s}`, [], s));
      used.add(`__${s}`);
    }

    const walk = (list: ColumnDef<T>[], groups: ColumnDef<T>[]) => {
      for (const raw of list) {
        if (raw.children?.length) {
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
    this.headerDepth = Math.max(1, ...out.map((c) => c.groups.length + 1));
    this.refresh();
  }

  refresh(): void {
    const vis = this.all.filter((c) => !c.hidden);
    this.panes = {
      left: vis.filter((c) => c.pinned === 'left'),
      center: vis.filter((c) => !c.pinned),
      right: vis.filter((c) => c.pinned === 'right'),
    };
    this.displayed = [...this.panes.left, ...this.panes.center, ...this.panes.right];
    this.layout();
  }

  /** Grows `flex` columns to fill `available` pixels, then sets x offsets. */
  applyFlex(available: number): boolean {
    const isFlex = (c: Column<T>) => !!c.def.flex && !c.flexLocked;
    const flexCols = this.displayed.filter(isFlex);
    if (!flexCols.length || available <= 0) return false;
    const fixed = this.displayed.filter((c) => !isFlex(c)).reduce((s, c) => s + c.width, 0);
    const totalFlex = flexCols.reduce((s, c) => s + (c.def.flex ?? 0), 0);
    const remaining = Math.max(0, available - fixed);
    let changed = false;
    for (const c of flexCols) {
      const share = Math.floor((remaining * (c.def.flex ?? 0)) / totalFlex);
      const w = Math.max(c.minWidth, Math.min(c.maxWidth, share));
      if (w !== c.width) changed = true;
      c.width = w;
    }
    this.layout();
    return changed;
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
